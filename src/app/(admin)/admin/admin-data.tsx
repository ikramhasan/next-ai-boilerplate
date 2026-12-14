/*
 * PLACEHOLDER: the admin pages' data, printed as JSON so the gate and the
 * data layer can be checked end to end before the real UI exists.
 */
export function AdminData({ name, data }: { name: string; data: unknown }) {
  return (
    <pre
      data-testid={`admin-data-${name}`}
      className="max-h-[70vh] overflow-auto rounded-md border p-3 font-mono text-xs"
    >
      {JSON.stringify(data, null, 2)}
    </pre>
  );
}
