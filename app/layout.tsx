import "./globals.css";
import "highlight.js/styles/github-dark.css";
export const metadata = { title: "Hydra" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
