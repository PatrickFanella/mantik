import { useCallback } from "react";
import { getRouteApi } from "@tanstack/react-router";
import { StockPage } from "@/stock/StockPage";
import { sectionViews } from "@/sections/registry";
import { SectionBar } from "./SectionBar";
import { tableView, type TableView } from "./search";
import { builtSection, findSection, type SectionInfo, type TabInfo } from "./tabs";

const route = getRouteApi("/$tab/$section");

/** SectionPage is one tab's section bar and the open section. */
export function SectionPage() {
  const { tab, section } = route.useParams();
  const view = route.useSearch();
  const navigate = route.useNavigate();
  const found = findSection(tab, section);
  const built = builtSection(tab, section);
  const View = sectionViews[`${tab}/${section}`];

  // Filter and sort replace the history entry; opening or closing a row adds
  // one, so Back closes a row.
  const setView = useCallback(
    (patch: Partial<TableView>, push = false) => navigate({ search: (prev) => tableView({ ...prev, ...patch }), replace: !push }),
    [navigate],
  );

  // In the Stocks tab, an id that is no section is a symbol: /stocks/NVDA.
  // The route's beforeLoad refuses every other unknown section.
  if (!found) return tab === "stocks" ? <StockPage symbol={section} /> : null;
  return (
    <>
      <SectionBar tab={found.tab} current={section} book={view.book} />
      {View && built ? (
        <View key={`${tab}/${section}`} everySeconds={built.everySeconds} view={view} setView={setView} />
      ) : (
        <NotYet tab={found.tab} section={found.section} />
      )}
    </>
  );
}

function NotYet({ tab, section }: { tab: TabInfo; section: SectionInfo }) {
  return (
    <div className="space-y-1 p-4">
      <p>
        {tab.title} › {section.title} is not in the web app yet.
      </p>
      <p className="text-muted-foreground">
        The terminal app has it: run <code className="font-mono">mantik</code> on the host and open {tab.title} › {section.title}.
      </p>
    </div>
  );
}
