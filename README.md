# Git Commit Explorer

Petite application web autonome (HTML/CSS/JS) pour examiner un dépôt GitHub.

## Fonctions

- Coller une URL `https://github.com/owner/repo`
- Liste des branches
- Historique des commits par branche
- Date/heure exacte de l'auteur et du committer
- Affichage en heure locale du navigateur + valeur UTC ISO
- SHA complet et SHA court
- Message de commit
- Auteur Git + compte GitHub associé lorsqu'il existe
- Détection visuelle lorsque `Author date != Committer date`
- Parents du commit
- Lien direct vers le commit sur GitHub
- Arborescence complète des fichiers au snapshot d'un commit
- Pagination 25/50/100 commits
- Token GitHub optionnel, conservé uniquement en mémoire de la page

## Utilisation

1. Ouvrir `index.html` dans un navigateur moderne.
2. Coller l'URL d'un dépôt GitHub.
3. Cliquer sur **Analyser**.
4. Sélectionner une branche.
5. Cliquer sur le message d'un commit pour voir ses détails et l'arborescence des fichiers.

## Token GitHub

Pour un dépôt public, le token n'est pas obligatoire.

Sans authentification, GitHub applique un quota API plus faible. Pour un usage fréquent ou un dépôt privé, utiliser de préférence un **fine-grained personal access token** limité aux dépôts nécessaires et avec seulement l'accès `Contents: Read`.

Le token n'est pas sauvegardé par l'application : pas de `localStorage`, pas de cookie.

## Remarque importante sur les dates

Git distingue notamment :

- `Author date` : date associée à l'auteur du commit.
- `Committer date` : date à laquelle ce commit a été créé/enregistré dans sa forme actuelle.

Après un `rebase`, `commit --amend`, cherry-pick, etc., ces deux dates peuvent être différentes.

L'API GitHub renvoie ces dates en ISO 8601. L'application affiche :
- la conversion dans le fuseau horaire du navigateur ;
- la valeur UTC exacte renvoyée par GitHub.

## Limites

- L'API Git Trees de GitHub peut tronquer les très gros arbres récursifs.
- L'application cible github.com, pas GitLab/Bitbucket.
