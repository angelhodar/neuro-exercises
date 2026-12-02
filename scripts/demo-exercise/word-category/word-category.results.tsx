import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { WordCategoryResult } from "@/scripts/demo-exercise/word-category/word-category.schema";

export function Results({ results }: { results: WordCategoryResult[] }) {
  const correct = results.filter((result) => result.isCorrect).length;
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">
        Resultados: Clasificación de palabras
      </h2>
      <p>Puntuación: {`${correct}/${results.length}`}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Ensayo</TableHead>
            <TableHead>Palabra</TableHead>
            <TableHead>Categoría elegida</TableHead>
            <TableHead>Categoría correcta</TableHead>
            <TableHead>Evaluación</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {results.map((result, index) => (
            // Trials can repeat the same word once the list cycles.
            // oxlint-disable-next-line react/no-array-index-key -- Submitted rows are never reordered or edited.
            <TableRow key={index}>
              <TableCell>{index + 1}</TableCell>
              <TableCell>{result.word}</TableCell>
              <TableCell>{result.selectedCategory}</TableCell>
              <TableCell>{result.expectedCategory}</TableCell>
              <TableCell>
                {result.isCorrect ? "Correcta" : "Incorrecta"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
