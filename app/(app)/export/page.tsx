import ModuleHeader from "@/components/ModuleHeader";

export default function ExportPage() {
  return (
    <div>
      <ModuleHeader
        title="Export"
        description="Handle outbound documentation and export compliance."
        art="crane"
      />
      <div className="rounded-xl border border-dashed border-zinc-300 bg-white px-4 py-10 text-center">
        <p className="text-xs text-zinc-500">
          Export module — content coming soon.
        </p>
      </div>
    </div>
  );
}
