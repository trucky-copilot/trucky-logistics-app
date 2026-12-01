// Reglas de escritura por campo (pruebas Demo 30-nov): los campos de números
// solo aceptan números y los de nombres solo aceptan letras. Se aplican al escribir
// y al pegar, así lo que se guarda ya viene limpio.

// Solo dígitos (MC, DOT). maxLen corta el largo.
export const soloDigitos = (v, maxLen = 8) => String(v ?? '').replace(/\D/g, '').slice(0, maxLen);

// Teléfono: dígitos y los signos normales de un número (+ espacio guion paréntesis punto).
export const soloTelefono = (v) => String(v ?? '').replace(/[^\d+\s().-]/g, '').slice(0, 20);

// Nombres: letras (con tildes y ñ), espacios, punto, apóstrofo y guion. Sin números.
export const soloNombre = (v, maxLen = 80) => String(v ?? '').replace(/[^\p{L}\s.'-]/gu, '').slice(0, maxLen);

// Horas: dígitos, dos puntos, guion y espacios ("08:00", "08:00 - 10:00"). Sin letras.
export const soloHora = (v) => String(v ?? '').replace(/[^\d:\s-]/g, '').slice(0, 20);
