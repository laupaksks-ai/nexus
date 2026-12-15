import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = { title: "Política de privacidad" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Política de privacidad" updated="15 de diciembre de 2026">
      <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-warning">
        Borrador inicial redactado según la Ley 25.326 de Protección de Datos Personales. Debe ser revisado por un asesor legal antes de la comercialización.
      </p>
      <h2>1. Quiénes somos y qué rol cumplimos</h2>
      <p>
        BARBER OS es una plataforma de software para la gestión de barberías. Respecto de los datos de las <strong>cuentas de usuario</strong> (dueños y empleados de barberías),
        BARBER OS es responsable del tratamiento. Respecto de los datos de los <strong>clientes de cada barbería</strong>, la barbería es la responsable y BARBER OS actúa como
        prestador del servicio de tratamiento por cuenta de ella (art. 25, Ley 25.326), sin usarlos para fines propios.
      </p>
      <h2>2. Datos que tratamos</h2>
      <ul>
        <li>Cuentas: nombre, correo electrónico, teléfono opcional y registros de acceso.</li>
        <li>Clientes de las barberías: nombre, teléfono, correo opcional, historial de turnos y cobros, preferencias y notas cargadas por la barbería.</li>
        <li>No almacenamos datos de tarjetas: los pagos se procesan a través de proveedores certificados (Mercado Pago).</li>
      </ul>
      <h2>3. Finalidad</h2>
      <p>Prestar el servicio: reservas, agenda, comunicación operativa sobre turnos, gestión comercial de la barbería y facturación de la suscripción.</p>
      <h2>4. Comunicaciones promocionales y consentimiento</h2>
      <p>
        Las barberías solo pueden enviar mensajes promocionales a clientes que hayan dado su consentimiento expreso. El sistema registra la fecha y el origen de ese consentimiento
        y permite revocarlo en cualquier momento.
      </p>
      <h2>5. Seguridad</h2>
      <ul>
        <li>Aislamiento de datos por barbería a nivel de base de datos (Row Level Security).</li>
        <li>Accesos por rol: cada persona ve solo lo que su función requiere.</li>
        <li>Auditoría inmutable de los cambios sobre datos sensibles.</li>
        <li>El personal de BARBER OS no accede a los datos de los clientes de las barberías salvo pedido expreso de soporte, que queda registrado.</li>
      </ul>
      <h2>6. Derechos de los titulares</h2>
      <p>
        Los titulares pueden ejercer los derechos de acceso, rectificación, actualización y supresión (arts. 14 a 16, Ley 25.326). Los clientes de una barbería deben dirigirse
        primero a esa barbería; BARBER OS colabora para que pueda responder. El acceso es gratuito en intervalos no inferiores a seis meses, salvo interés legítimo.
      </p>
      <p>
        La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley N° 25.326, tiene la atribución de atender las denuncias y reclamos que
        interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.
      </p>
      <h2>7. Conservación</h2>
      <p>
        Los datos se conservan mientras la cuenta esté activa. Si la suscripción se suspende o cancela, los datos se preservan para permitir la reactivación y se eliminan a
        pedido de la barbería o según la política de retención vigente.
      </p>
      <h2>8. Proveedores</h2>
      <p>Usamos proveedores de infraestructura (alojamiento, base de datos, correo, mensajería y pagos) que cumplen estándares de seguridad reconocidos.</p>
    </LegalPage>
  );
}
