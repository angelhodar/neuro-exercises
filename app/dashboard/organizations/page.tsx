import { Building2, Calendar, Edit, Mail, Users } from "lucide-react";
import Link from "next/link";
import { getAllOrganizations } from "@/app/actions/organizations";
import {
  DashboardHeader,
  DashboardHeaderDescription,
  DashboardHeaderTitle,
} from "@/app/dashboard/dashboard-header";
import CreateOrganizationButton from "@/app/dashboard/organizations/components/create-organization-button";
import DeleteOrganizationButton from "@/app/dashboard/organizations/components/delete-organization-button";
import EditOrganizationButton from "@/app/dashboard/organizations/components/edit-organization-button";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAuth } from "@/lib/auth/require-auth";
import { hasRole } from "@/lib/auth/roles";
import { formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function OrganizationsPage() {
  const user = await requireAuth();
  const organizations = await getAllOrganizations();

  return (
    <div className="flex flex-1 flex-col gap-6 p-6">
      <DashboardHeader>
        <div>
          <DashboardHeaderTitle>Organizaciones</DashboardHeaderTitle>
          <DashboardHeaderDescription>
            Gestiona las organizaciones y sus miembros.
          </DashboardHeaderDescription>
        </div>
        <CreateOrganizationButton />
      </DashboardHeader>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Logo</TableHead>
            <TableHead>Nombre</TableHead>
            <TableHead>Miembros</TableHead>
            <TableHead>Invitaciones</TableHead>
            <TableHead>Fecha de creación</TableHead>
            <TableHead>Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {organizations.map((org) => {
            const membership = org.members.find(
              (entry) => entry.userId === user.id
            );
            const isOwner = hasRole(membership?.role, "owner");
            const canManage = isOwner || hasRole(membership?.role, "admin");
            return (
              <TableRow key={org.id}>
                <TableCell>
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                    {org.logo ? (
                      // oxlint-disable-next-line nextjs/no-img-element -- The organization logo URL is dynamic.
                      <img
                        alt={org.name}
                        className="h-8 w-8 rounded-full object-cover"
                        height={32}
                        src={org.logo}
                        width={32}
                      />
                    ) : (
                      <Building2 className="h-5 w-5 text-primary" />
                    )}
                  </div>
                </TableCell>
                <TableCell className="font-medium">{org.name}</TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-muted-foreground" />
                    <span>{org.members?.length || 0} miembros</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-muted-foreground" />
                    <span>{org.invitations?.length || 0} invitaciones</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    <span>{formatDate(String(org.createdAt))}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-3">
                    <Button
                      render={
                        <Link href={`/dashboard/organizations/${org.id}`} />
                      }
                      size="sm"
                      variant="outline"
                    >
                      <Users className="h-4 w-4" />
                    </Button>
                    {canManage && (
                      <EditOrganizationButton
                        organization={org}
                        size="sm"
                        variant="outline"
                      >
                        <Edit className="h-4 w-4" />
                      </EditOrganizationButton>
                    )}
                    {/*<Button variant="outline" size="sm" render={<Link href={`/dashboard/organizations/${org.id}/invitations`} />}>
                          <Mail className="h-4 w-4" />
                      </Button>*/}
                    {isOwner && <DeleteOrganizationButton organization={org} />}
                  </div>
                </TableCell>
              </TableRow>
            );
          })}
          {organizations.length === 0 && (
            <TableRow>
              <TableCell className="py-8 text-center" colSpan={7}>
                <div className="flex flex-col items-center gap-2">
                  <Building2 className="h-8 w-8 text-muted-foreground" />
                  <p className="text-muted-foreground">
                    No hay organizaciones creadas
                  </p>
                  <CreateOrganizationButton />
                </div>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
