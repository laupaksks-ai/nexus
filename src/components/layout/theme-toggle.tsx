"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

export const THEME_KEY = "kn-theme";

/** Se ejecuta antes de pintar: aplica el tema guardado sin parpadeo. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"){document.documentElement.classList.remove("dark");document.documentElement.style.colorScheme="light"}}catch(e){}`;

export function ThemeToggle() {
  const [dark, setDark] = useState(true);
  useEffect(() => {
    // Sincroniza el ícono con el tema aplicado por THEME_SCRIPT (solo existe en el navegador).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    try {
      localStorage.setItem(THEME_KEY, next ? "dark" : "light");
    } catch {
      /* modo privado: el tema no se recuerda */
    }
  }

  return (
    <Button variant="ghost" size="icon" onClick={toggle} aria-label={dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"} title={dark ? "Modo claro" : "Modo oscuro"}>
      {dark ? <Sun /> : <Moon />}
    </Button>
  );
}
