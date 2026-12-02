"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { deleteExerciseLink } from "@/app/actions/links";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/hooks/use-confirm";
import { getErrorMessage } from "@/lib/errors/messages";

interface DeleteLinkButtonProps {
  linkId: number;
}

export function DeleteLinkButton({ linkId }: DeleteLinkButtonProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const { confirm } = useConfirm();

  const handleDelete = async () => {
    const confirmed = await confirm({
      description:
        "Esta acción no se puede deshacer. El enlace dejará de funcionar y se perderán todos los datos asociados.",
      title: "¿Estás seguro?",
    });

    if (!confirmed) {
      return;
    }

    try {
      setIsDeleting(true);
      const result = await deleteExerciseLink(linkId);
      if (!result.ok) {
        toast.error(getErrorMessage(result.error.code));
        return;
      }
      toast.success("Enlace eliminado exitosamente");
      // Recargar la página para mostrar los cambios
      window.location.reload();
    } catch {
      toast.error("Error al eliminar el enlace");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Button
      className="h-8 w-8 p-0 text-destructive hover:text-destructive"
      disabled={isDeleting}
      onClick={handleDelete}
      size="sm"
      variant="ghost"
    >
      <Trash2 className="h-4 w-4" />
      <span className="sr-only">Eliminar enlace</span>
    </Button>
  );
}
