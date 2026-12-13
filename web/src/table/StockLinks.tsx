import { Fragment } from "react";
import { Link } from "@tanstack/react-router";
import { stockLink } from "@/lib/stock";

/** StockLinks writes stock symbols as links to their pages. A link inside a
 * table row does not open the row's details. It needs the router. */
export function StockLinks({ symbols }: { symbols: string[] }) {
  return symbols.map((symbol, i) => (
    <Fragment key={i}>
      {i > 0 && " "}
      <Link {...stockLink(symbol)} onClick={(e) => e.stopPropagation()} className="underline underline-offset-2">
        {symbol}
      </Link>
    </Fragment>
  ));
}
