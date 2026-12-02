import { Building2, User } from "lucide-react";
import { redirect } from "next/navigation";
import { getUsers } from "@/app/actions/users";
import {
  DashboardHeader,
  DashboardHeaderDescription,
  DashboardHeaderTitle,
} from "@/app/dashboard/dashboard-header";
import AddUserButton from "@/app/dashboard/users/add-user-button";
import { Badge } from "@/components/ui/badge";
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

export default async function UsersPage() {
  const currentUser = await requireAuth();
  if (!hasRole(currentUser.role, "admin")) {
    redirect("/dashboard");
  }
  const users = await getUsers();

  return (
    <div className="flex flex-1 flex-col gap-6 p-6">
      <DashboardHeader>
        <div className="flex w-full items-center justify-between">
          <div>
            <DashboardHeaderTitle>Usuarios</DashboardHeaderTitle>
            <DashboardHeaderDescription>
              Gestiona y visualiza todos los usuarios de la plataforma
            </DashboardHeaderDescription>
          </div>
          <AddUserButton />
        </div>
      </DashboardHeader>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Avatar</TableHead>
            <TableHead>Nombre</TableHead>
            <TableHead>Email</TableHead>
            <TableHead>Organizaciones</TableHead>
            <TableHead>Fecha de creación</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((user) => (
            <TableRow key={user.id}>
              <TableCell>
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                  <User className="h-5 w-5 text-primary" />
                </div>
              </TableCell>
              <TableCell className="font-medium">{user.name}</TableCell>
              <TableCell>{user.email}</TableCell>
              <TableCell>
                {user.memberships && user.memberships.length > 0 ? (
                  <Badge className="text-xs" variant="outline">
                    <Building2 className="mr-1 h-3 w-3" />
                    {user.memberships[0].organization.name}
                  </Badge>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    Sin organizaciones
                  </span>
                )}
              </TableCell>
              <TableCell>{formatDate(String(user.createdAt))}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
