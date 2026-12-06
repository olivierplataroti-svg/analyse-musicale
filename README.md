# Analyse musicale

Application en français pour comprendre et mémoriser une partition. Elle propose six vues complémentaires : forme, phrases, motifs, harmonie, notes cibles et rythme, avec tonalité, annotations et carnet de notes.

L’icône fuchsia choisie, avec une loupe rose nacré, des notes blanches, des reflets et des ombres douces, est utilisée dans l’en-tête et pour l’ajout à l’écran d’accueil sur iPad.

## Utilisation

- Import de MusicXML, XML, MXL, PDF ou image. Les documents reconnus sont à vérifier avant analyse, car la reconnaissance optique reste imparfaite.
- Bibliothèque, corrections, couleurs et carnets conservés dans le navigateur. Les partitions personnelles ne sont pas envoyées dans ce dépôt.
- Sauvegarde et restauration JSON pour conserver ou transférer les morceaux et annotations, notamment lors du passage de l’ancien site à GitHub Pages.
- Les 40 partitions des Bases de l’improvisation sont intégrées à « Mes morceaux », regroupées par standards, tétrades, autres chapitres et exercices complémentaires. Leurs transcriptions MusicXML, préparées à partir des 137 pages, s’ouvrent directement avec les analyses. Aucun moteur de reconnaissance n’est lancé pour ces chapitres. Le PDF original reste accessible ; il est chargé à la demande puis conservé sur l’appareil lorsque le stockage le permet. Les transcriptions personnelles et les annotations sont préservées, y compris lors de la restauration d’une ancienne sauvegarde.
- Édition du titre complet et des accords par mesure, depuis la portée ou le bouton « Modifier les accords ». Les corrections et leurs positions sont conservées dans la sauvegarde et actualisent l’analyse.
- La reconnaissance PDF/image nécessite une connexion pour télécharger les modèles au premier usage. Elle est effectuée dans le navigateur et peut prendre du temps sur iPad.

## Développement

Node.js 24 ou ultérieur. Aucune installation de dépendances n’est nécessaire.

```sh
npm test
npm run build
python3 -m http.server 4173 --directory out
```

Ouvrir http://localhost:4173. `dist/` contient les sources statiques et les ressources tierces. `scripts/build.mjs` produit `out/` avec des URL versionnées. `test/` contient les vérifications de l’analyse et de la publication.

## Publication

Dans les réglages GitHub du dépôt, ouvrir **Pages**, puis sélectionner **GitHub Actions** comme source. Le workflow `pages.yml` vérifie, construit et publie le site à chaque modification de `main`.

GitHub Pages ne permet pas de définir les en-têtes HTTP nécessaires à la mémoire partagée. `coi-serviceworker.js`, limité au répertoire de cette application, les fournit sans cache hors ligne. Une actualisation automatique peut avoir lieu lors de la toute première ouverture, avant le démarrage de l’application.

## Composants tiers

Les licences et notices des bibliothèques et modèles sont conservées dans `dist/vendor/` et `dist/recognition/`. La reconnaissance repose notamment sur homr, ONNX Runtime, Pyodide et Tesseract. L’affichage utilise Verovio et PDF.js.

Les tables de caractères PDF sont regroupées dans `dist/vendor/pdfjs/cmaps.json.gz`. La construction vérifie leur empreinte SHA-256 et les restitue individuellement pour PDF.js.
