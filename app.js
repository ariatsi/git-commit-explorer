(() => {
  "use strict";

  const API = "https://api.github.com";
  const API_VERSION = "2026-03-10";

  /**
   * @typedef {Object} RepositoryData
   * @property {string} full_name
   * @property {string|null} description
   * @property {string|null} default_branch
   * @property {boolean} private
   * @property {string} [visibility]
   */

  const state = {
    provider: "GitHub",
    owner: "",
    repo: "",
    /** @type {RepositoryData|null} */
    repoData: null,
    token: "",
    branches: [],
    currentBranch: null,
    currentPage: 1,
    hasNextPage: false
  };

  const $ = (sel) => document.querySelector(sel);
  const els = {
    repoForm: $("#repoForm"),
    repoUrl: $("#repoUrl"),
    token: $("#token"),
    toggleToken: $("#toggleToken"),
    status: $("#status"),
    rateLimit: $("#rateLimit"),
    repoSummary: $("#repoSummary"),
    repoName: $("#repoName"),
    repoDescription: $("#repoDescription"),
    branchCount: $("#branchCount"),
    defaultBranch: $("#defaultBranch"),
    repoVisibility: $("#repoVisibility"),
    workspace: $("#workspace"),
    branchList: $("#branchList"),
    branchSearch: $("#branchSearch"),
    refreshBranches: $("#refreshBranches"),
    branchTitle: $("#branchTitle"),
    branchHead: $("#branchHead"),
    perPage: $("#perPage"),
    refreshCommits: $("#refreshCommits"),
    commitEmpty: $("#commitEmpty"),
    commitList: $("#commitList"),
    prevPage: $("#prevPage"),
    nextPage: $("#nextPage"),
    pageInfo: $("#pageInfo"),
    branchTemplate: $("#branchTemplate"),
    commitTemplate: $("#commitTemplate"),
    commitDialog: $("#commitDialog"),
    closeDialog: $("#closeDialog"),
    dialogTitle: $("#dialogTitle"),
    commitDetails: $("#commitDetails"),
    treeStatus: $("#treeStatus"),
    treeCount: $("#treeCount"),
    fileTree: $("#fileTree")
  };

  function parseRepoUrl(value) {
    let url;
    try { url = new URL(value.trim()); }
    catch { throw new Error("URL de dépôt invalide."); }
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.port) {
      throw new Error("Utilise une URL HTTPS de dépôt.");
    }
    const provider = ["github.com", "www.github.com"].includes(host) ? "GitHub"
      : ["gitlab.com", "www.gitlab.com"].includes(host) ? "GitLab" : null;
    if (!provider) throw new Error("Seuls github.com et gitlab.com sont pris en charge.");
    let parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (provider === "GitLab" && parts.includes("-")) parts = parts.slice(0, parts.indexOf("-"));
    if (provider === "GitHub") parts = parts.slice(0, 2);
    if (parts.length < 2 || parts.some(p => !p || p.includes("/") || p === "." || p === "..")) {
      throw new Error("URL attendue : https://github.com/owner/repo ou https://gitlab.com/groupe/projet");
    }
    parts[parts.length - 1] = parts.at(-1).replace(/\.git$/i, "");
    if (!parts.at(-1)) throw new Error("Nom de dépôt manquant.");
    return { provider, owner: parts.slice(0, -1).join("/"), repo: parts.at(-1) };
  }

  function isGitLab() { return state.provider === "GitLab"; }

  function repoPath() {
    return isGitLab()
      ? `/projects/${encodeURIComponent(`${state.owner}/${state.repo}`)}`
      : `/repos/${encodeURIComponent(state.owner)}/${encodeURIComponent(state.repo)}`;
  }

  function headers() {
    const h = isGitLab() ? { Accept: "application/json" } : {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": API_VERSION
    };
    if (state.token) {
      if (isGitLab()) h["PRIVATE-TOKEN"] = state.token;
      else h.Authorization = `Bearer ${state.token}`;
    }
    return h;
  }

  function hasNext(response, count, perPage) {
    const next = response.headers.get("x-next-page");
    const link = response.headers.get("link");
    if (next !== null) return Boolean(next);
    if (link !== null) return /rel="next"/.test(link);
    // GitLab may not expose pagination headers in some browser contexts.
    return isGitLab() && count === perPage;
  }

  function normalizeCommit(c) {
    if (!isGitLab()) return c;
    return {
      sha: c.id, html_url: c.web_url,
      commit: {
        message: c.message,
        author: { name: c.author_name, email: c.author_email, date: c.authored_date },
        committer: { name: c.committer_name, email: c.committer_email, date: c.committed_date }
      },
      parents: (c.parent_ids || []).map(sha => ({ sha }))
    };
  }

  async function api(path) {
    const response = await fetch(`${isGitLab() ? "https://gitlab.com/api/v4" : API}${path}`, { headers: headers() });
    updateRateLimit(response.headers);

    if (!response.ok) {
      let message = `${response.status} ${response.statusText}`;
      try {
        const body = await response.json();
        if (body?.message) message = body.message;
      } catch {}

      if (response.status === 401) message = `Token ${state.provider} refusé ou expiré.`;
      if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
        message = "Quota GitHub API atteint. Ajoute un token GitHub en lecture seule puis réessaie.";
      }
      if (response.status === 429) message = "Quota API atteint. Réessaie plus tard.";
      if (response.status === 404) {
        message = "Dépôt introuvable, ou dépôt privé inaccessible avec ce token.";
      }

      throw new Error(message);
    }

    return { data: await response.json(), response };
  }

  function updateRateLimit(headers) {
    const remaining = headers.get("x-ratelimit-remaining");
    const limit = headers.get("x-ratelimit-limit");
    const reset = headers.get("x-ratelimit-reset");

    if (!remaining || !limit) return;

    let text = `API : ${remaining}/${limit} requêtes restantes`;
    if (reset) {
      const d = new Date(Number(reset) * 1000);
      text += ` · reset ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
    }
    els.rateLimit.textContent = text;
  }

  function setStatus(message = "", type = "") {
    if (!message) {
      els.status.className = "status hidden";
      els.status.textContent = "";
      return;
    }
    els.status.className = `status ${type}`.trim();
    els.status.textContent = message;
  }

  function setLoading(button, loading, loadingText = "Chargement…") {
    if (!button) return;
    if (loading) {
      button.dataset.originalText = button.textContent;
      button.textContent = loadingText;
      button.disabled = true;
    } else {
      button.textContent = button.dataset.originalText || button.textContent;
      button.disabled = false;
    }
  }

  function shortSha(sha) {
    return (sha || "").slice(0, 10);
  }

  function preciseLocalDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    return new Intl.DateTimeFormat("fr-FR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "short"
    }).format(d);
  }

  function utcDate(iso) {
    if (!iso) return "—";
    return new Date(iso).toISOString();
  }

  function firstLine(text = "") {
    return text.split(/\r?\n/)[0] || "(sans message)";
  }

  function escapeHtml(value = "") {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  async function loadRepository() {
    const { owner, repo, provider } = parseRepoUrl(els.repoUrl.value);

    state.provider = provider;
    els.rateLimit.textContent = "";
    state.owner = owner;
    state.repo = repo;
    state.token = els.token.value.trim();
    state.currentBranch = null;
    state.currentPage = 1;

    setStatus(`Chargement de ${owner}/${repo}…`);
    els.workspace.classList.add("hidden");
    els.repoSummary.classList.add("hidden");

    const repoResult = await api(repoPath());
    state.repoData = isGitLab() ? { ...repoResult.data, full_name: repoResult.data.path_with_namespace, private: repoResult.data.visibility !== "public" } : repoResult.data;

    await loadBranches();

    els.repoName.textContent = state.repoData.full_name;
    els.repoDescription.textContent = state.repoData.description || "Aucune description.";
    els.branchCount.textContent = String(state.branches.length);
    els.defaultBranch.textContent = state.repoData.default_branch || "—";
    els.repoVisibility.textContent = isGitLab() && state.repoData.visibility === "internal" ? "interne" : state.repoData.private ? "privé" : "public";
    els.repoSummary.classList.remove("hidden");
    els.workspace.classList.remove("hidden");

    setStatus(`Dépôt chargé : ${state.repoData.full_name}`, "success");

    const preferred = state.branches.find(b => b.name === state.repoData.default_branch) || state.branches[0];
    if (preferred) await selectBranch(preferred.name);
    else { els.commitList.innerHTML = ""; els.commitEmpty.classList.remove("hidden"); els.commitEmpty.textContent = "Aucune branche."; els.branchTitle.textContent = "Aucune branche"; els.branchHead.textContent = ""; els.refreshCommits.disabled = true; els.prevPage.disabled = true; els.nextPage.disabled = true; }
  }

  async function loadBranches() {
    els.branchList.innerHTML = "";
    const all = [];
    let page = 1;

    while (true) {
      const { data, response } = await api(
        `${repoPath()}${isGitLab() ? "/repository" : ""}/branches?per_page=100&page=${page}`
      );
      all.push(...(isGitLab() ? data.map(b => ({ ...b, commit: { ...b.commit, sha: b.commit.id } })) : data));

      if (!hasNext(response, data.length, 100)) break;

      page += 1;
      // Garde-fou pour éviter une boucle anormale.
      if (page > 100) throw new Error("Trop de pages de branches à charger.");
    }

    state.branches = all;
    renderBranches();
  }

  function renderBranches() {
    const filter = els.branchSearch.value.trim().toLowerCase();
    els.branchList.innerHTML = "";

    const branches = state.branches.filter(b => b.name.toLowerCase().includes(filter));

    if (!branches.length) {
      els.branchList.innerHTML = `<div class="empty-state" style="padding:30px 10px">Aucune branche.</div>`;
      return;
    }

    for (const branch of branches) {
      const node = els.branchTemplate.content.cloneNode(true);
      const button = node.querySelector(".branch-item");
      const name = node.querySelector(".branch-name");
      const sha = node.querySelector(".branch-sha");

      name.textContent = branch.name;
      sha.textContent = shortSha(branch.commit.sha);
      button.dataset.branch = branch.name;
      button.title = branch.name;
      if (branch.name === state.currentBranch) button.classList.add("active");
      button.addEventListener("click", () => selectBranch(branch.name));

      els.branchList.appendChild(node);
    }
  }

  async function selectBranch(name, page = 1) {
    state.currentBranch = name;
    state.currentPage = page;
    renderBranches();

    const branch = state.branches.find(b => b.name === name);
    els.branchTitle.textContent = name;
    els.branchHead.textContent = branch ? `HEAD ${branch.commit.sha}` : "";
    els.refreshCommits.disabled = false;

    await loadCommits();
  }

  async function loadCommits() {
    if (!state.currentBranch) return;

    const perPage = Number(els.perPage.value);
    const params = new URLSearchParams({
      [isGitLab() ? "ref_name" : "sha"]: state.currentBranch,
      per_page: String(perPage),
      page: String(state.currentPage)
    });

    els.commitList.innerHTML = "";
    els.commitEmpty.classList.remove("hidden");
    els.commitEmpty.textContent = "Chargement des commits…";
    els.prevPage.disabled = true;
    els.nextPage.disabled = true;

    try {
      const { data, response } = await api(
        `${repoPath()}${isGitLab() ? "/repository" : ""}/commits?${params}`
      );

      els.commitEmpty.classList.toggle("hidden", data.length > 0);
      if (!data.length) els.commitEmpty.textContent = "Aucun commit sur cette page.";

      renderCommits(data.map(normalizeCommit));

      state.hasNextPage = hasNext(response, data.length, perPage);

      els.prevPage.disabled = state.currentPage <= 1;
      els.nextPage.disabled = !state.hasNextPage;
      els.pageInfo.textContent = `Page ${state.currentPage} · ${data.length} commit${data.length > 1 ? "s" : ""}`;
    } catch (err) {
      els.commitEmpty.classList.remove("hidden");
      els.commitEmpty.textContent = `Erreur : ${err.message}`;
      throw err;
    }
  }

  function renderCommits(commits) {
    els.commitList.innerHTML = "";

    for (const item of commits) {
      const node = els.commitTemplate.content.cloneNode(true);
      //const card = node.querySelector(".commit-card");
      const msg = node.querySelector(".commit-message");
      const authorName = node.querySelector(".author-name");
      const shaBtn = node.querySelector(".sha-button");
      const gh = node.querySelector(".open-github");
      const authorLocal = node.querySelector(".author-local");
      const authorIso = node.querySelector(".author-iso");
      const committerLocal = node.querySelector(".committer-local");
      const committerIso = node.querySelector(".committer-iso");
      const diffBadge = node.querySelector(".date-diff-badge");
      const parentsInfo = node.querySelector(".parents-info");

      const authorDate = item.commit?.author?.date;
      const committerDate = item.commit?.committer?.date;

      msg.textContent = firstLine(item.commit?.message);
      msg.title = item.commit?.message || "";
      msg.addEventListener("click", () => openCommit(item));

      const login = item.author?.login;
      authorName.textContent = login
        ? `${item.commit?.author?.name || login} (@${login})`
        : (item.commit?.author?.name || "Auteur inconnu");

      shaBtn.textContent = shortSha(item.sha);
      shaBtn.title = `Copier ${item.sha}`;
      shaBtn.addEventListener("click", async () => {
        try {
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(item.sha);
          } else {
            const ta = document.createElement("textarea");
            ta.value = item.sha;
            ta.style.position = "fixed";
            ta.style.opacity = "0";
            document.body.appendChild(ta);
            ta.select();
            // Fallback for environments where the Clipboard API is unavailable.
            // noinspection JSDeprecatedSymbols
            document.execCommand("copy");
            ta.remove();
          }
          const old = shaBtn.textContent;
          shaBtn.textContent = "copié ✓";
          setTimeout(() => shaBtn.textContent = old, 900);
        } catch {
          shaBtn.title = item.sha;
        }
      });

      gh.href = item.html_url;
      gh.textContent = `${state.provider} ↗`;
      authorLocal.textContent = preciseLocalDate(authorDate);
      authorIso.textContent = `UTC ${utcDate(authorDate)}`;
      committerLocal.textContent = preciseLocalDate(committerDate);
      committerIso.textContent = `UTC ${utcDate(committerDate)}`;

      if (authorDate && committerDate && new Date(authorDate).getTime() !== new Date(committerDate).getTime()) {
        diffBadge.classList.remove("hidden");
        diffBadge.title = `Écart : ${formatDuration(Math.abs(new Date(committerDate) - new Date(authorDate)))}`;
      }

      const parents = item.parents?.length || 0;
      parentsInfo.textContent = `${parents} parent${parents > 1 ? "s" : ""}`;

      els.commitList.appendChild(node);
    }
  }

  function formatDuration(ms) {
    const s = Math.floor(ms / 1000);
    const days = Math.floor(s / 86400);
    const hours = Math.floor((s % 86400) / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = s % 60;

    const parts = [];
    if (days) parts.push(`${days}j`);
    if (hours) parts.push(`${hours}h`);
    if (mins) parts.push(`${mins}min`);
    if (secs || !parts.length) parts.push(`${secs}s`);
    return parts.join(" ");
  }

  async function openCommit(item) {
    els.dialogTitle.textContent = item.sha;
    els.commitDetails.innerHTML = "";
    els.fileTree.innerHTML = "";
    els.treeCount.textContent = "";
    els.treeStatus.textContent = "Chargement de l’arborescence…";

    const author = item.commit?.author || {};
    const committer = item.commit?.committer || {};
    const authorLogin = item.author?.login ? `@${item.author.login}` : "—";
    const committerLogin = item.committer?.login ? `@${item.committer.login}` : "—";

    const details = [
      ["Message", item.commit?.message || "—", true],
      ["Auteur Git", `${author.name || "—"} · ${author.email || "—"} · ${authorLogin}`],
      ["Author date", `${preciseLocalDate(author.date)}\nUTC ${utcDate(author.date)}`],
      ["Committer Git", `${committer.name || "—"} · ${committer.email || "—"} · ${committerLogin}`],
      ["Committer date", `${preciseLocalDate(committer.date)}\nUTC ${utcDate(committer.date)}`],
      ["Parents", (item.parents || []).map(p => p.sha).join("\n") || "aucun"]
    ];

    for (const [label, value, full] of details) {
      const div = document.createElement("div");
      div.className = `detail-card${full ? " full" : ""}`;
      div.innerHTML = `<span class="label">${escapeHtml(label)}</span><span class="${label.includes("date") || label === "Parents" ? "mono" : ""}">${escapeHtml(value).replaceAll("\n","<br>")}</span>`;
      els.commitDetails.appendChild(div);
    }

    els.commitDialog.showModal();

    try {
      if (isGitLab()) {
        const tree = [];
        let page = 1;
        while (true) {
          const params = new URLSearchParams({ ref: item.sha, recursive: "true", per_page: "100", page: String(page) });
          const { data, response } = await api(`${repoPath()}/repository/tree?${params}`);
          tree.push(...data);
          if (!hasNext(response, data.length, 100)) break;
          if (++page > 1000) { renderTree({ tree, truncated: true }); return; }
        }
        renderTree({ tree });
        return;
      }
      const fullCommit = await api(
        `/repos/${encodeURIComponent(state.owner)}/${encodeURIComponent(state.repo)}/git/commits/${item.sha}`
      );

      const treeSha = fullCommit.data.tree?.sha;
      if (!treeSha) {
        els.treeStatus.textContent =
            "Impossible de charger l’arborescence : SHA de l’arbre introuvable.";
        return;
      }

      const treeResult = await api(
        `/repos/${encodeURIComponent(state.owner)}/${encodeURIComponent(state.repo)}/git/trees/${treeSha}?recursive=1`
      );
      renderTree(treeResult.data);
    } catch (err) {
      els.treeStatus.textContent = `Impossible de charger l’arborescence : ${err.message}`;
    }
  }

  function renderTree(treeData) {
    const entries = treeData.tree || [];
    const numberFormatter = new Intl.NumberFormat("fr-FR");

    els.fileTree.innerHTML = "";
    els.treeStatus.textContent = treeData.truncated
      ? `Arborescence tronquée : dépôt très volumineux (${state.provider}).`
      : "";
    els.treeCount.textContent = `${entries.length.toLocaleString("fr-FR")} entrée${entries.length > 1 ? "s" : ""}`;

    for (const entry of entries) {
      const row = document.createElement("div");
      row.className = "tree-row";

      const icon = entry.type === "tree" ? "▰" : entry.type === "commit" ? "↗" : "▪";
      const cls = entry.type === "tree" ? "tree-folder" : "tree-file";
      const size = typeof entry.size === "number"
          ? `${numberFormatter.format(entry.size)} o`
          : "";

      row.innerHTML = `
        <span class="${cls}">${icon}</span>
        <span class="tree-path mono">${escapeHtml(entry.path)}</span>
        <span class="tree-size">${size}</span>
      `;
      els.fileTree.appendChild(row);
    }
  }

  els.repoForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = event.submitter;

    try {
      setLoading(submit, true, "Analyse…");
      await loadRepository();
    } catch (err) {
      setStatus(err.message, "error");
    } finally {
      setLoading(submit, false);
    }
  });

  els.toggleToken.addEventListener("click", () => {
    const show = els.token.type === "password";
    els.token.type = show ? "text" : "password";
    els.toggleToken.textContent = show ? "⊘" : "◉";
  });

  els.branchSearch.addEventListener("input", renderBranches);

  els.refreshBranches.addEventListener("click", async () => {
    try {
      setStatus("Actualisation des branches…");
      await loadBranches();
      setStatus("Branches actualisées.", "success");
    } catch (err) {
      setStatus(err.message, "error");
    }
  });

  els.refreshCommits.addEventListener("click", async () => {
    try {
      await loadCommits();
    } catch (err) {
      setStatus(err.message, "error");
    }
  });

  els.perPage.addEventListener("change", async () => {
    if (!state.currentBranch) return;
    state.currentPage = 1;
    try {
      await loadCommits();
    } catch (err) {
      setStatus(err.message, "error");
    }
  });

  els.prevPage.addEventListener("click", async () => {
    if (state.currentPage <= 1) return;
    state.currentPage -= 1;
    try {
      await loadCommits();
    } catch (err) {
      setStatus(err.message, "error");
    }
  });

  els.nextPage.addEventListener("click", async () => {
    if (!state.hasNextPage) return;
    state.currentPage += 1;
    try {
      await loadCommits();
    } catch (err) {
      setStatus(err.message, "error");
    }
  });

  els.closeDialog.addEventListener("click", () => els.commitDialog.close());

  els.commitDialog.addEventListener("click", (event) => {
    const rect = els.commitDialog.getBoundingClientRect();
    const inside = (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    );
    if (!inside) els.commitDialog.close();
  });
})();
