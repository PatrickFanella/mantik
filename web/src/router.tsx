// Routes: /<tab>/<section>, with the section's view in the search string
// (layout/search.ts). / opens Home and /<tab> opens the tab's first section,
// as the terminal app does. In the Stocks tab an id that is no section is a
// stock: /stocks/NVDA (see StockPage).
import { createRootRoute, createRoute, createRouter, notFound, redirect, type RouterHistory } from "@tanstack/react-router";
import { SectionPage } from "./layout/SectionPage";
import { NotFound, Shell } from "./layout/Shell";
import { parseSearch, stringifySearch, tableView } from "./layout/search";
import { findSection, tabs } from "./layout/tabs";

const rootRoute = createRootRoute({ component: Shell, notFoundComponent: NotFound });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/$tab/$section", params: { tab: "home", section: "home" }, replace: true });
  },
});

const tabRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$tab",
  beforeLoad: ({ params }) => {
    const tab = tabs.find((t) => t.id === params.tab);
    if (!tab) throw notFound();
    throw redirect({ to: "/$tab/$section", params: { tab: tab.id, section: tab.sections[0].id }, replace: true });
  },
});

const sectionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$tab/$section",
  validateSearch: tableView,
  beforeLoad: ({ params }) => {
    if (findSection(params.tab, params.section)) return;
    if (params.tab !== "stocks") throw notFound();
    // Section ids are lower case and symbols upper case, so a lower-case
    // symbol opens its stock.
    const symbol = params.section.toUpperCase();
    if (symbol !== params.section) throw redirect({ to: "/$tab/$section", params: { tab: "stocks", section: symbol }, replace: true });
  },
  component: SectionPage,
});

const routeTree = rootRoute.addChildren([indexRoute, tabRoute, sectionRoute]);

export function makeRouter(history?: RouterHistory) {
  return createRouter({ routeTree, history, parseSearch, stringifySearch, defaultNotFoundComponent: NotFound });
}

export type AppRouter = ReturnType<typeof makeRouter>;

declare module "@tanstack/react-router" {
  interface Register {
    router: AppRouter;
  }
}
