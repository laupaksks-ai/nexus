import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Términos del servicio" };

export default function TermsPage() {
  return (
    <LegalPage title="Términos del servicio" updated="15 de diciembre de 2026">
      <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-warning">Borrador inicial. Debe ser revisado por un asesor legal antes de la comercialización.</p>
      <h2>1. El servicio</h2>
      <p>BARBER OS es un software como servicio (SaaS) para la gestión de barberías, que se contrata mediante una suscripción mensual.</p>
      <h2>2. Prueba gratuita</h2>
      <p>Cada barbería nueva comienza con un período de prueba gratuito. Durante la prueba no se realiza ningún cobro.</p>
      <h2>3. Suscripción y pagos</h2>
      <p>
        Los precios vigentes se publican en el sitio y pueden actualizarse con aviso previo. Si un pago no se acredita, la cuenta puede pasar a estado de deuda y luego ser
        suspendida. La suspensión no elimina los datos: la cuenta puede reactivarse regularizando el pago.
      </p>
      <h2>4. Responsabilidades de la barbería</h2>
      <ul>
        <li>Cargar información veraz y obtener el consentimiento de sus clientes cuando corresponda.</li>
        <li>Gestionar los accesos de su equipo y mantener la confidencialidad de sus credenciales.</li>
        <li>Cumplir la normativa aplicable, incluida la Ley 25.326 de Protección de Datos Personales.</li>
      </ul>
      <h2>5. Disponibilidad</h2>
      <p>Trabajamos para que el servicio esté disponible de forma continua, con copias de seguridad periódicas. Pueden existir interrupciones por mantenimiento.</p>
      <h2>6. Baja</h2>
      <p>La barbería puede cancelar su suscripción en cualquier momento y solicitar la exportación o eliminación de sus datos.</p>
    </LegalPage>
  );
}
