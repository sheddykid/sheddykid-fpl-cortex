// Page markup registry. The dashboard shell and router stay in main.ts.
import { overviewPage } from "./overview.js";
import { plannerPage } from "./planner.js";
import { playersPage } from "./players.js";
import { transferLabPage } from "./transfer-lab-lineup.js";
import { fixturesPage } from "./fixtures.js";
import { rankPage } from "./rank.js";
import { injuriesPage } from "./injuries.js";
import { newsInboxPage } from "./news-inbox.js";
import { setPiecesPage } from "./set-pieces.js";
import { formPage } from "./form.js";
import { performancePage } from "./performance.js";
import { watchlistPage } from "./watchlist.js";

export const pageMarkup = {
  overview: overviewPage,
  planner: plannerPage,
  players: playersPage,
  transferLab: transferLabPage,
  fixtures: fixturesPage,
  rank: rankPage,
  injuries: injuriesPage,
  newsInbox: newsInboxPage,
  setPieces: setPiecesPage,
  form: formPage,
  performance: performancePage,
  watchlist: watchlistPage,
};
