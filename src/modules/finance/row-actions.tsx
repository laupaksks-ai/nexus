"use client";

import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { deleteTransactionAction } from "@/modules/finance/actions";
import { TransactionFormDialog } from "@/modules/finance/transaction-form-dialog";
import type { Category, Transaction } from "@/types/domain";

export function TransactionRowActions({
  transaction,
  categories,
  customers,
}: {
  transaction: Transaction;
  categories: Category[];
  customers: { id: string; name: string }[];
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <div className="flex justify-end gap-1">
      <TransactionFormDialog
        transaction={transaction}
        categories={categories}
        customers={customers}
        trigger={
          <Button variant="ghost" size="icon-sm" aria-label="Editar">
            <Pencil />
          </Button>
        }
      />
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Más acciones">
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <ConfirmAction
            title="¿Eliminar movimiento?"
            description="Esta acción no se puede deshacer. Los indicadores se recalcularán."
            confirmLabel="Eliminar"
            action={() => deleteTransactionAction(transaction.id)}
            onDone={() => setMenuOpen(false)}
            trigger={
              <DropdownMenuItem variant="destructive" onSelect={(e) => e.preventDefault()}>
                <Trash2 /> Eliminar
              </DropdownMenuItem>
            }
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
