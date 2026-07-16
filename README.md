# 📈 Dashboard Portefeuille

Dashboard web de gestion d'actifs (actions, ETF, futures) avec suivi du
portefeuille en pseudo temps réel.

![aperçu](docs/screenshot.png)

## Fonctionnalités

- **Synthèse** : valeur totale (convertie en EUR), plus/moins-value latente,
  variation du jour, nombre de positions.
- **Graphique de cours** interactif (SVG maison, crosshair + tooltip) avec
  périodes 1J / 5J / 1M / 6M / 1A / 5A.
- **Répartition** du portefeuille par classe d'actifs et par position.
- **Tableau des positions** : quantité, PRU, cours, variation du jour,
  valeur, +/- value, poids — clic sur une ligne pour afficher son graphique.
- **Gestion des positions** : ajout (avec autocomplétion des symboles
  Yahoo Finance), édition, suppression ; multiplicateur pour les futures
  (ex. ES=F ×50) ; persistance dans `data/portfolio.json`.
- **Pseudo temps réel** : rafraîchissement automatique toutes les 15 s
  (cours Yahoo Finance différés de ~15 min selon les places).
- **Mode simulation** : si le réseau est indisponible, le serveur bascule
  automatiquement sur une marche aléatoire réaliste (badge orange dans
  l'en-tête).
- **Multi-devises** : les positions en USD/GBP/CHF… sont converties en EUR
  via les taux de change en direct.
- Thème clair / sombre (suit le système, bascule manuelle possible).

## Démarrage

Aucune dépendance à installer — il ne faut que **Node.js ≥ 18** :

```bash
npm start
# puis ouvrir http://localhost:3000
```

Le port se change avec la variable d'environnement `PORT` :

```bash
PORT=8080 npm start
```

## Accès depuis un téléphone

L'interface est responsive (colonnes secondaires masquées, tuiles compactes,
graphique tactile). Pour y accéder depuis votre téléphone :

1. Téléphone et ordinateur sur le **même réseau Wi-Fi** ;
2. Lancez `npm start` — le serveur affiche l'URL réseau, par exemple
   `http://192.168.1.24:3000` ;
3. Ouvrez cette URL dans le navigateur du téléphone (autorisez le port 3000
   dans le pare-feu si besoin).

## Source de données

Les cours proviennent de l'API publique non officielle de Yahoo Finance
(`query1.finance.yahoo.com`), relayée par le serveur Node pour contourner le
CORS et mise en cache (15 s pour les cotations, 1–10 min pour l'historique).
Les symboles sont ceux de Yahoo Finance :

| Exemple    | Actif                        |
|------------|------------------------------|
| `AAPL`     | Apple (NASDAQ)               |
| `MC.PA`    | LVMH (Euronext Paris)        |
| `CW8.PA`   | Amundi MSCI World (ETF)      |
| `SPY`      | SPDR S&P 500 (ETF)           |
| `ES=F`     | Future E-mini S&P 500        |
| `GC=F`     | Future Or                    |

> ⚠️ Données fournies à titre indicatif (différées), ne pas utiliser pour du
> trading en production.

## API

| Méthode  | Route                              | Description                          |
|----------|------------------------------------|--------------------------------------|
| `GET`    | `/api/portfolio`                   | Liste des positions                  |
| `POST`   | `/api/positions`                   | Ajouter une position                 |
| `PUT`    | `/api/positions/:id`               | Modifier une position                |
| `DELETE` | `/api/positions/:id`               | Supprimer une position               |
| `GET`    | `/api/quotes?symbols=AAPL,MC.PA`   | Cotations + taux de change           |
| `GET`    | `/api/history?symbol=AAPL&range=1d`| Historique (`1d 5d 1mo 6mo 1y 5y`)   |
| `GET`    | `/api/search?q=apple`              | Recherche de symboles                |

## Structure

```
server.js          Serveur HTTP (zéro dépendance) : statique + API
src/market.js      Yahoo Finance + cache + simulateur de repli
src/store.js       Persistance du portefeuille (data/portfolio.json)
public/            Frontend (HTML / CSS / JS vanilla)
data/portfolio.json  Votre portefeuille (créé au premier lancement)
```
