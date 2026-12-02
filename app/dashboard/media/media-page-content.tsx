"use client";

import {
  DashboardHeader,
  DashboardHeaderActions,
  DashboardHeaderDescription,
  DashboardHeaderTitle,
} from "@/app/dashboard/dashboard-header";
import CreateMediaDropdownButton from "@/app/dashboard/media/create-media-dropdown-button";
import MediaSearch from "@/app/dashboard/media/media-filters";
import { MediaGrid } from "@/app/dashboard/media/media-grid";

export default function MediaPageContent() {
  return (
    <div className="p-6">
      <DashboardHeader>
        <div>
          <DashboardHeaderTitle>Biblioteca multimedia</DashboardHeaderTitle>
          <DashboardHeaderDescription>
            Gestiona archivos multimedia para los ejercicios
          </DashboardHeaderDescription>
        </div>
        <DashboardHeaderActions>
          <MediaSearch />
          <CreateMediaDropdownButton />
        </DashboardHeaderActions>
      </DashboardHeader>

      <MediaGrid />
    </div>
  );
}
