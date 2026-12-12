insert into ai_analyses (org_id, animal_id, input_text, image_count, result, urgency, red_flags, model, created_by, created_at)
select o.id, (select a.id from animals a join species s on s.id=a.species_id where s.code ilike 'bov%' order by a.code limit 1),
 'Ternero con tos y decaído desde ayer. Come menos que el resto del lote.', 0,
 $j${
 "summary":"Ternero con tos y decaimiento de aproximadamente un día de evolución, con menor consumo de alimento que el resto del lote.",
 "observed_signs":["Tos","Decaimiento","Disminución del consumo de alimento"],
 "hypotheses":[
  {"name":"Problemas respiratorios infecciosos","rationale":"La tos junto con decaimiento y menor apetito es un cuadro que con frecuencia se asocia a afecciones respiratorias en terneros, sobre todo ante cambios de clima o estrés."},
  {"name":"Factores ambientales o de manejo","rationale":"Polvo, corrientes de aire, hacinamiento o transporte reciente pueden irritar las vías respiratorias y favorecer este tipo de signos."}
 ],
 "risks":[{"risk":"Contagio a otros terneros del lote","level":"moderate"},{"risk":"Progresión a un cuadro respiratorio más grave","level":"moderate"}],
 "zoonotic_risk":false,
 "zoonotic_note":"",
 "preventive_measures":["Separar al ternero en un corral limpio, seco y reparado del viento","Asegurar acceso permanente a agua limpia","Registrar temperatura, apetito y frecuencia respiratoria dos veces por día","Revisar al resto del lote en busca de signos similares"],
 "biosecurity_measures":["Usar guantes y lavarse las manos después de manipularlo","Utilizar utensilios y bebederos exclusivos para el animal separado","Atenderlo al final de la recorrida para no trasladar agentes al resto"],
 "vet_indications":["Si aparece dificultad respiratoria, respiración con la boca abierta o secreción nasal abundante","Si deja de comer o no se levanta","Si otros terneros presentan los mismos signos"],
 "questions":["¿Tiene fiebre? ¿Cuál es su temperatura rectal?","¿Presenta secreción nasal u ocular?","¿Hubo transporte, destete o cambio de clima en los últimos días?","¿Hay otros animales con tos en el lote?"],
 "urgency":"priority",
 "urgency_reason":"Los signos son moderados y de inicio reciente, pero pueden progresar y afectar al lote: conviene programar una evaluación veterinaria en los próximos días y vigilar de cerca.",
 "suggested_title":"Ternero con tos y decaimiento",
 "limitations":"No se informó temperatura, edad exacta ni antecedentes sanitarios, y no se adjuntaron imágenes. El análisis es orientativo y no reemplaza la evaluación de un profesional veterinario."
 }$j$::jsonb,
 'priority', '{}', 'demo', '11111111-1111-4111-8111-111111111111', now() - interval '2 hours'
from organizations o;
