"use client";

import { Pause, Volume2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

interface ExerciseAudioButtonProps {
  audioSrc?: string;
}

export function ExerciseAudioButton({ audioSrc }: ExerciseAudioButtonProps) {
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);

  if (!audioSrc) {
    return null;
  }

  const handleToggleAudio = async () => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }

    if (isPlayingAudio) {
      audio.pause();
      setIsPlayingAudio(false);
      return;
    }
    try {
      await audio.play();
    } catch {
      toast.error("No se pudo reproducir el audio");
    }
  };

  const handleAudioEnded = () => {
    setIsPlayingAudio(false);
  };

  return (
    <>
      <Button
        className="bg-blue-600 px-8 py-3 text-lg text-white hover:bg-blue-700"
        onClick={handleToggleAudio}
        size="lg"
      >
        {isPlayingAudio ? (
          <>
            <Pause className="mr-2 h-6 w-6" />
            <span>Pausar</span>
          </>
        ) : (
          <>
            <Volume2 className="mr-2 h-6 w-6" />
            <span>Instrucciones</span>
          </>
        )}
      </Button>

      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Exercise audio instructions have no captions available. */}
      <audio
        onEnded={handleAudioEnded}
        onPlay={() => setIsPlayingAudio(true)}
        preload="none"
        ref={audioRef}
      >
        <source src={audioSrc} type="audio/mpeg" />
        Tu navegador no soporta el elemento de audio.
      </audio>
    </>
  );
}
