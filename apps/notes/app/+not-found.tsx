import { Redirect, usePathname } from "expo-router";

export default function NotFoundRedirect() {
  const pathname = usePathname();
  const page = pathname.endsWith(".html") ? pathname.slice(0, -".html".length) : "";
  return <Redirect href={page === "/capture" ? "/capture" : "/"} />;
}
