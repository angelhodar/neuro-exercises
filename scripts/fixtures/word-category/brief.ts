import type { ExerciseBrief } from "@/lib/schemas/exercise-refinement";

export const wordCategoryBrief = {
  accessibilityConsiderations: [
    "Mostrar las palabras y categorías como texto y permitir elegir una categoría con el teclado.",
    "Indicar si una respuesta es correcta o incorrecta con texto.",
  ],
  completionCriteria:
    "En el modo por ensayos, terminar al completar el número configurado.",
  configurableParameters: [
    "Número de ensayos.",
    "Orden normal o inverso de las palabras.",
  ],
  difficultyAndProgression:
    "La dificultad no cambia. En orden normal se empieza por Manzana; en orden inverso, por Zapato. La lista vuelve a empezar en el mismo orden si hacen falta más ensayos.",
  feedback:
    "Mostrar la evaluación de cada respuesta en los resultados al terminar.",
  resultsToRecord: [
    "Puntuación total: un punto por cada categoría correcta y ninguno por una categoría incorrecta.",
    "Para cada ensayo, mostrar la palabra, la categoría elegida, la categoría correcta y la evaluación.",
  ],
  stimuli: ["Palabras en español. Las categorías son Frutas, Animales y Ropa."],
  summary:
    "Clasificación de palabras: elegir la categoría que corresponde a cada palabra.",
  taskFlow: [
    "Mostrar una palabra y las tres categorías.",
    "Registrar una sola respuesta cuando se elige una categoría.",
    "Continuar con la siguiente palabra hasta finalizar.",
  ],
} satisfies ExerciseBrief;

export const wordCategoryReviewScenario = `
## Review scenario

Configure two trials and reverse the word order. Confirm that the first word is
the last word of the normal list. Answer the first trial correctly and the
second deliberately incorrectly. Compare both result rows and the overall
score with those choices.
`;
