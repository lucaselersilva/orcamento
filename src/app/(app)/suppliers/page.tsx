import Link from "next/link";
import { deleteSupplierAction, saveSupplierAction } from "@/app/actions";
import { MessageBanner } from "@/components/message-banner";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getSuppliersPageData } from "@/lib/queries";

export default async function SuppliersPage({
  searchParams,
}: {
  searchParams: Promise<{ success?: string; error?: string }>;
}) {
  const params = await searchParams;
  const { suppliers, supplierQuotes, works } = await getSuppliersPageData();
  const quoteCountBySupplier = new Map(
    suppliers.map((supplier) => [
      supplier.id,
      supplierQuotes.filter((quote) => quote.supplier_id === supplier.id).length,
    ]),
  );
  const relatedWorksBySupplier = new Map(
    suppliers.map((supplier) => [
      supplier.id,
      Array.from(
        new Set(
          supplierQuotes
            .filter((quote) => quote.supplier_id === supplier.id)
            .map((quote) => works.find((work) => work.id === quote.work_id)?.name)
            .filter((name): name is string => Boolean(name)),
        ),
      ),
    ]),
  );

  return (
    <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
      <div className="space-y-6">
        <MessageBanner type="success" message={params.success} />
        <MessageBanner type="error" message={params.error} />

        <Card>
          <CardHeader>
            <CardTitle>Novo fornecedor</CardTitle>
            <CardDescription>Cadastre uma vez e reutilize em todas as obras e cotacoes.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={saveSupplierAction} className="grid gap-4">
              <input type="hidden" name="return_path" value="/suppliers" />
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="supplier_name">Nome</Label><Input id="supplier_name" name="name" placeholder="Fornecedor ABC" required /></div>
                <div className="space-y-2"><Label htmlFor="supplier_contact_name">Contato</Label><Input id="supplier_contact_name" name="contact_name" placeholder="Maria Souza" /></div>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="supplier_email">E-mail</Label><Input id="supplier_email" name="email" type="email" placeholder="contato@fornecedor.com" /></div>
                <div className="space-y-2"><Label htmlFor="supplier_phone">Telefone</Label><Input id="supplier_phone" name="phone" placeholder="(11) 99999-0000" /></div>
              </div>
              <div className="space-y-2"><Label htmlFor="supplier_notes">Observacoes</Label><Textarea id="supplier_notes" name="notes" placeholder="Especialidade, regiao atendida, condicoes comerciais." /></div>
              <SubmitButton pendingLabel="Salvando fornecedor...">Adicionar fornecedor</SubmitButton>
            </form>
          </CardContent>
        </Card>

        <section className="grid gap-4 md:grid-cols-3">
          <Card><CardHeader className="pb-2"><CardDescription>Fornecedores</CardDescription><CardTitle>{suppliers.length}</CardTitle></CardHeader></Card>
          <Card><CardHeader className="pb-2"><CardDescription>Cotacoes vinculadas</CardDescription><CardTitle>{supplierQuotes.length}</CardTitle></CardHeader></Card>
          <Card><CardHeader className="pb-2"><CardDescription>Obras atendidas</CardDescription><CardTitle>{new Set(supplierQuotes.map((quote) => quote.work_id)).size}</CardTitle></CardHeader></Card>
        </section>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Base de fornecedores</CardTitle>
          <CardDescription>Resumo compacto com edicao sob demanda e uso por obra.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {suppliers.length === 0 ? (
            <div className="rounded-2xl border border-dashed p-6 text-sm text-muted-foreground">
              Nenhum fornecedor cadastrado ainda.
            </div>
          ) : (
            suppliers.map((supplier) => {
              const relatedWorks = relatedWorksBySupplier.get(supplier.id) ?? [];
              return (
                <div key={supplier.id} className="rounded-2xl border p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <p className="font-semibold">{supplier.name}</p>
                        <Badge variant="accent">{quoteCountBySupplier.get(supplier.id) ?? 0} cotacao(oes)</Badge>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {supplier.contact_name || "Contato nao informado"}
                        {supplier.email ? ` • ${supplier.email}` : ""}
                        {supplier.phone ? ` • ${supplier.phone}` : ""}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {relatedWorks.length > 0 ? `Usado em: ${relatedWorks.join(", ")}` : "Ainda sem uso em cotacoes"}
                      </p>
                    </div>
                    <form action={deleteSupplierAction}>
                      <input type="hidden" name="supplier_id" value={supplier.id} />
                      <input type="hidden" name="return_path" value="/suppliers" />
                      <SubmitButton variant="ghost" pendingLabel="...">Excluir</SubmitButton>
                    </form>
                  </div>

                  <details className="mt-4 rounded-2xl bg-muted/60">
                    <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold">Editar fornecedor</summary>
                    <form action={saveSupplierAction} className="grid gap-4 border-t px-4 pb-4 pt-4">
                      <input type="hidden" name="supplier_id" value={supplier.id} />
                      <input type="hidden" name="return_path" value="/suppliers" />
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2"><Label htmlFor={`supplier-name-${supplier.id}`}>Nome</Label><Input id={`supplier-name-${supplier.id}`} name="name" defaultValue={supplier.name} required /></div>
                        <div className="space-y-2"><Label htmlFor={`supplier-contact-${supplier.id}`}>Contato</Label><Input id={`supplier-contact-${supplier.id}`} name="contact_name" defaultValue={supplier.contact_name || ""} /></div>
                      </div>
                      <div className="grid gap-4 md:grid-cols-2">
                        <div className="space-y-2"><Label htmlFor={`supplier-email-${supplier.id}`}>E-mail</Label><Input id={`supplier-email-${supplier.id}`} name="email" type="email" defaultValue={supplier.email || ""} /></div>
                        <div className="space-y-2"><Label htmlFor={`supplier-phone-${supplier.id}`}>Telefone</Label><Input id={`supplier-phone-${supplier.id}`} name="phone" defaultValue={supplier.phone || ""} /></div>
                      </div>
                      <div className="space-y-2"><Label htmlFor={`supplier-notes-${supplier.id}`}>Observacoes</Label><Textarea id={`supplier-notes-${supplier.id}`} name="notes" defaultValue={supplier.notes || ""} /></div>
                      <div className="flex items-center justify-between gap-3">
                        <Link href="/works" className="text-sm font-semibold text-primary">Ir para obras</Link>
                        <SubmitButton pendingLabel="Atualizando...">Atualizar fornecedor</SubmitButton>
                      </div>
                    </form>
                  </details>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}
