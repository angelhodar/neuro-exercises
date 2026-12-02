"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Download, Loader2, Search } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { searchImages } from "@/app/actions/media";
import { transferImagesToLibrary } from "@/app/actions/media-images";
import {
  MultimediaCard,
  MultimediaCardThumbnail,
  MultimediaCardTitle,
} from "@/components/media/multimedia-card";
import { Selectable } from "@/components/selectable";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/errors/messages";
import type {
  DownloadableImage,
  ImageResult,
  SearchResponse,
} from "@/lib/media/search";

const searchSchema = z.object({
  query: z.string().min(1, "Introduce un criterio de búsqueda"),
});

type SearchSchema = z.infer<typeof searchSchema>;

interface SearchImagesDialogProps {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export default function SearchImagesDialog({
  open,
  setOpen,
}: SearchImagesDialogProps) {
  const [isSearching, setIsSearching] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [searchResults, setSearchResults] = useState<ImageResult[]>([]);
  const [selectedImages, setSelectedImages] = useState<Set<number>>(new Set());

  const form = useForm<SearchSchema>({
    defaultValues: {
      query: "",
    },
    resolver: zodResolver(searchSchema),
  });

  const onSubmit = async (values: SearchSchema) => {
    setIsSearching(true);
    try {
      const result = await searchImages(values.query);
      if (!result.ok) {
        toast.error(getErrorMessage(result.error.code));
        return;
      }
      const data: SearchResponse = result.data;
      setSearchResults(data.images);
      if (data.images.length > 0) {
        toast.success(`${data.images.length} imágenes encontradas`);
      } else {
        toast.info("No se encontraron imágenes para tu búsqueda");
      }
    } catch (error) {
      console.error(error);
      toast.error("Error buscando imágenes");
    } finally {
      setIsSearching(false);
    }
  };

  const handleImageClick = (image: ImageResult) => {
    setSelectedImages((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(image.position)) {
        newSet.delete(image.position);
      } else {
        newSet.add(image.position);
      }
      return newSet;
    });
  };

  const handleDownloadSelected = async () => {
    if (selectedImages.size === 0) {
      return;
    }

    setIsDownloading(true);

    try {
      const selectedImageResults = searchResults.filter((img) =>
        selectedImages.has(img.position)
      );

      const downloadableImages: DownloadableImage[] = selectedImageResults.map(
        (img) => ({
          imageHeight: img.imageHeight,
          imageUrl: img.imageUrl,
          imageWidth: img.imageWidth,
          title: img.title,
        })
      );

      const transfer = await transferImagesToLibrary(downloadableImages);
      if (!transfer.ok) {
        toast.error(getErrorMessage(transfer.error.code));
        return;
      }
      const results = transfer.data;

      const successCount = results.filter((r) => r.success).length;
      const errorCount = results.filter((r) => !r.success).length;

      if (errorCount > 0) {
        toast.warning(
          `${successCount} imágenes descargadas, ${errorCount} errores`
        );
      } else {
        toast.success(
          `${successCount} imágenes transferidas exitosamente a tu biblioteca`
        );
      }

      setSelectedImages(new Set());

      if (errorCount === 0) {
        setOpen(false);
      }
    } catch (error) {
      console.error(error);
      toast.error("Error descargando las imágenes");
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-7xl">
        <DialogHeader>
          <DialogTitle>Buscar imágenes</DialogTitle>
          <DialogDescription>
            Introduce un criterio de búsqueda para encontrar imágenes en Google.
            Luego puedes seleccionar varias imágenes y transferirlas a tu
            biblioteca en la plataforma
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
            <FormField
              control={form.control}
              name="query"
              render={({ field }) => (
                <FormItem>
                  <FormControl>
                    <div className="flex gap-2">
                      <Input
                        placeholder="Ej: Manzana roja, perro corriendo, etc."
                        {...field}
                        className="flex-1"
                      />
                      <Button disabled={isSearching} type="submit">
                        {isSearching ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Search className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
          </form>
        </Form>

        {searchResults.length > 0 && (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-muted-foreground">
                {selectedImages.size} de {searchResults.length} seleccionadas
              </span>
              {selectedImages.size > 0 && (
                <Button
                  disabled={isDownloading}
                  onClick={handleDownloadSelected}
                  size="sm"
                >
                  {isDownloading ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  Transferir a mi biblioteca
                </Button>
              )}
            </div>
            <div className="grid flex-1 grid-cols-2 gap-4 overflow-y-auto p-2 md:grid-cols-3">
              {searchResults.map((image) => (
                <Selectable
                  key={image.position}
                  onClick={() => handleImageClick(image)}
                  selected={selectedImages.has(image.position)}
                >
                  <MultimediaCard
                    alt={image.title}
                    className="h-full"
                    preview={false}
                    src={image.thumbnailUrl}
                    type="image"
                  >
                    <MultimediaCardThumbnail />
                    <MultimediaCardTitle className="line-clamp-2 pb-1 whitespace-normal">
                      {image.title}
                    </MultimediaCardTitle>
                    <p className="truncate px-3 pb-2 text-xs text-muted-foreground">
                      {image.source}
                    </p>
                  </MultimediaCard>
                </Selectable>
              ))}
            </div>
          </div>
        )}

        {isSearching && (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="mr-2 h-6 w-6 animate-spin" />
            <span>Buscando imágenes...</span>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
