import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "kullanıcıadınınyanında#CTRLolanlarderneği",
  description: "CTRL Derneği — görevini seç, makamını sahiplen.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="tr"><body>{children}</body></html>;
}
