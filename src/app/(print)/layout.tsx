/** Páginas de impresión (etiquetas QR): fondo blanco, sin navegación. */
export default function PrintLayout({ children }: LayoutProps<"/">) {
  return <div className="min-h-dvh bg-white text-neutral-900 [color-scheme:light]">{children}</div>;
}
