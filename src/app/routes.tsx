import { useCallback, useEffect, useState } from "react";

export const ROUTES = ["playground", "results", "methodology"] as const;

export type Route = (typeof ROUTES)[number];

function parseHash(hash: string): Route {
  const value = hash.replace(/^#\/?/, "").split("/")[0];
  return (ROUTES as readonly string[]).includes(value ?? "")
    ? (value as Route)
    : "playground";
}

export function useHashRoute(): [Route, (route: Route) => void] {
  const [route, setRoute] = useState<Route>(() =>
    parseHash(typeof window === "undefined" ? "" : window.location.hash),
  );

  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  const navigate = useCallback((next: Route) => {
    window.location.hash = `/${next}`;
  }, []);

  return [route, navigate];
}
