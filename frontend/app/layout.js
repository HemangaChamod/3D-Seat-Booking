import "./globals.css";

export const metadata = {
  title: "3D Cinema Seat Booking",
  description: "Explore a 3D cinema auditorium and reserve your seats",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
