"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MailCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/form-field";
import { SubmitButton } from "@/components/shared/submit-button";
import { useServerAction } from "@/hooks/use-server-action";
import { forgotPasswordAction, signInAction, signUpAction, updatePasswordAction } from "@/modules/auth/actions";

export function SignInForm({ next }: { next?: string }) {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(signInAction, {
    onSuccess: (d) => {
      router.replace(d.redirectTo);
      router.refresh();
    },
  });
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <FormField label="Correo electrónico" htmlFor="email" error={fieldErrors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required placeholder="nombre@correo.com" />
      </FormField>
      <FormField label="Contraseña" htmlFor="password" error={fieldErrors.password}>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </FormField>
      <div className="-mt-1 text-right">
        <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-primary">
          ¿Olvidaste tu contraseña?
        </Link>
      </div>
      <SubmitButton pending={pending} className="w-full">
        Ingresar
      </SubmitButton>
    </form>
  );
}

export function SignUpForm() {
  const router = useRouter();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const { run, pending, fieldErrors } = useServerAction(signUpAction, {
    onSuccess: (d) => {
      if (d.needsConfirmation) setSentTo(email);
      else {
        router.replace("/onboarding");
        router.refresh();
      }
    },
  });
  if (sentTo) {
    return (
      <div className="rounded-xl border border-primary/30 bg-primary/5 p-5 text-sm">
        <MailCheck className="mb-3 size-6 text-primary" />
        <p className="font-medium">Revisá tu correo</p>
        <p className="mt-1 text-muted-foreground">
          Enviamos un enlace de confirmación a <span className="text-foreground">{sentTo}</span>. Abrilo para activar tu cuenta.
        </p>
      </div>
    );
  }
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Nombre y apellido" htmlFor="fullName" error={fieldErrors.fullName}>
        <Input id="fullName" name="fullName" autoComplete="name" required />
      </FormField>
      <FormField label="Correo electrónico" htmlFor="email" error={fieldErrors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </FormField>
      <FormField label="Contraseña" htmlFor="password" error={fieldErrors.password} hint="Mínimo 8 caracteres, con letras y números.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </FormField>
      <SubmitButton pending={pending} className="w-full">
        Crear cuenta
      </SubmitButton>
      <p className="text-center text-xs text-muted-foreground">Al registrarte aceptás los términos del servicio y la política de privacidad.</p>
    </form>
  );
}

export function ForgotPasswordForm() {
  const [done, setDone] = useState(false);
  const { run, pending, fieldErrors } = useServerAction(forgotPasswordAction, { onSuccess: () => setDone(true) });
  if (done) {
    return (
      <div className="rounded-xl border border-primary/30 bg-primary/5 p-5 text-sm">
        <MailCheck className="mb-3 size-6 text-primary" />
        Si el correo está registrado, vas a recibir un enlace para crear una nueva contraseña.
      </div>
    );
  }
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Correo electrónico" htmlFor="email" error={fieldErrors.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </FormField>
      <SubmitButton pending={pending} className="w-full">
        Enviar enlace
      </SubmitButton>
    </form>
  );
}

export function ResetPasswordForm() {
  const router = useRouter();
  const { run, pending, fieldErrors } = useServerAction(updatePasswordAction, {
    onSuccess: () => {
      router.replace("/dashboard");
      router.refresh();
    },
  });
  return (
    <form action={(fd) => void run(fd)} className="grid gap-4" noValidate>
      <FormField label="Nueva contraseña" htmlFor="password" error={fieldErrors.password} hint="Mínimo 8 caracteres, con letras y números.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required />
      </FormField>
      <FormField label="Repetí la contraseña" htmlFor="confirm" error={fieldErrors.confirm}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </FormField>
      <SubmitButton pending={pending} className="w-full">
        Guardar contraseña
      </SubmitButton>
    </form>
  );
}
