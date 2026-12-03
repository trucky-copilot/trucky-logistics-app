// E3/E4 (plan 3-dic): dos lugares solo son ruta si hay un conector entre ellos.
import { assertEquals } from 'jsr:@std/assert@1';
import { esRutaExplicita, pideNacional, nombreDelLugar } from '../base44/functions/marketChat/routeIntent.ts';

Deno.test('con conector es ruta', () => {
  assertEquals(esRutaExplicita('miami a tampa dry van', 'Miami, FL', 'Tampa, FL'), true);
  assertEquals(esRutaExplicita('De Miami a Tampa', 'Miami, FL', 'Tampa, FL'), true);
  assertEquals(esRutaExplicita('rate from Miami to Atlanta', 'Miami, FL', 'Atlanta, GA'), true);
  assertEquals(esRutaExplicita('Miami - Orlando reefer', 'Miami, FL', 'Orlando, FL'), true);
  assertEquals(esRutaExplicita('Miami → Orlando', 'Miami, FL', 'Orlando, FL'), true);
  assertEquals(esRutaExplicita('Tampa hasta Jacksonville', 'Tampa, FL', 'Jacksonville, FL'), true);
});

Deno.test('sin conector son lugares sueltos', () => {
  assertEquals(esRutaExplicita('tarifa promedio en Florida y Arizona a nivel nacional', 'Florida, FL', 'Arizona, AZ'), false);
  assertEquals(esRutaExplicita('promedio de dry van en Texas, Georgia', 'Texas, TX', 'Georgia, GA'), false);
  assertEquals(esRutaExplicita('Miami Tampa', 'Miami, FL', 'Tampa, FL'), false);
});

Deno.test('si un lugar no está en el mensaje no se decide', () => {
  assertEquals(esRutaExplicita('¿y con hazmat?', 'Miami, FL', 'Tampa, FL'), null);
  assertEquals(esRutaExplicita('cuanto a tampa', 'Miami, FL', 'Tampa, FL'), null);
});

Deno.test('terminales y tildes', () => {
  assertEquals(nombreDelLugar('Miami PEV, FL'), 'miami pev');
  assertEquals(esRutaExplicita('PEV a Orlando 40', 'Miami PEV, FL', 'Orlando, FL'), null);
  assertEquals(esRutaExplicita('Medellín y Bogotá', 'Medellin, XX', 'Bogota, XX'), false);
});

Deno.test('pide nacional', () => {
  assertEquals(pideNacional('tarifa a nivel nacional'), true);
  assertEquals(pideNacional('national rate dry van'), true);
  assertEquals(pideNacional('que equipo usa'), false);
});
