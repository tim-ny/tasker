/**
 * Active navigation for routes that are siblings in the router.
 * `/projects` must remain active on `/projects/<id>`, not only on `/projects`.
 */
export function isRouteActive(to: string, currentPath: string): boolean {
  const target = to.length > 1 && to.endsWith("/") ? to.slice(0, -1) : to;
  if (target === "/") return currentPath === "/" || currentPath === "";
  return currentPath === target || currentPath.startsWith(`${target}/`);
}
