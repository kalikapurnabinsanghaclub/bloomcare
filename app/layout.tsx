export const metadata = {
  title: "BloomCare",
  description: "Women's Health & Nutrition Tracker",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
