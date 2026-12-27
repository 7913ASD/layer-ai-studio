import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Layer · AI 应用工坊",
  description: "用自然语言构建、验证和改进一个能在浏览器中运行的小应用。",
  icons: { icon: "/favicon.svg" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
