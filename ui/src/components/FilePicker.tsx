import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ChevronUp, FileText, Folder, FolderOpen, Home, Loader2, X, Eye, EyeOff } from "@/components/ui/icons";
import { api } from "../api";

type Entry = { name: string; path: string; is_dir: boolean; size: number; hidden: boolean };

const sizeStr = (n: number) => {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} Kb`;
  return `${(n / 1024 / 1024).toFixed(1)} Mb`;
};

export default function FilePicker({
  open,
  mode,
  initialPath,
  onClose,
  onAttach,
  onUseFolder,
}: {
  open: boolean;
  mode: "attach" | "workspace";
  initialPath?: string;
  onClose: () => void;
  onAttach: (files: { path: string; name: string }[]) => void;
  onUseFolder: (path: string) => void;
}) {
  const [path, setPath] = useState<string>("");
  const [parent, setParent] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [filter, setFilter] = useState("");

  const load = async (p?: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await api.listDir(p);
      setPath(res.path);
      setParent(res.parent);
      setEntries(res.entries);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setSelected({});
    setFilter("");
    load(initialPath || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!open) return null;

  const parts = path.split("/").filter(Boolean);
  const shown = entries.filter(
    (e) =>
      (showHidden || !e.hidden) &&
      (!filter || e.name.toLowerCase().includes(filter.toLowerCase())),
  );
  const chosen = Object.values(selected);

  return (
    <div className="crewbot-dialog-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        className="crewbot-dialog-panel flex h-[660px] w-full max-w-[840px] flex-col overflow-hidden rounded-xl border border-border bg-background shadow-lg"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <FolderOpen className="size-4" />
          <div className="text-sm font-medium">
            {mode === "attach" ? "Attach files" : "Choose project folder"}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowHidden((v) => !v)}
              title="Show hidden files"
            >
              {showHidden ? <Eye /> : <EyeOff />} Hidden
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close file picker">
              <X />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1 border-b border-border px-3 py-2">
          <Button variant="ghost" size="icon-sm" onClick={() => load("/")} title="Root" aria-label="Root">
            /
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => parent && load(parent)}
            disabled={!parent}
            title="Up"
            aria-label="Up one folder"
          >
            <ChevronUp />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => load(initialPath || "")}
            title="Home"
            aria-label="Home"
          >
            <Home />
          </Button>
          <div className="ml-1 flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
            {parts.map((p, i) => (
              <span key={i} className="flex items-center gap-0.5">
                {i > 0 && <span className="text-muted-foreground">/</span>}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => load("/" + parts.slice(0, i + 1).join("/"))}
                  className="max-w-[220px] truncate"
                >
                  {p}
                </Button>
              </span>
            ))}
          </div>
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter…"
            className="w-36"
          />
        </div>

        {mode === "attach" && (
          <p className="border-b border-border px-4 py-2 text-xs text-muted-foreground">
            Images, text files, PDF, Word (.docx), Excel (.xlsx), and PowerPoint (.pptx) are supported. Up to 8 files, 2 MB each.
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="animate-spin" /> Reading…
            </div>
          )}
          {error && <div className="px-3 py-4 text-sm text-destructive">{error}</div>}
          {!loading &&
            shown.map((e) => {
              const isSel = !!selected[e.path] && !e.is_dir;
              return (
                <Button
                  variant={isSel ? "secondary" : "ghost"}
                  key={e.path}
                  onClick={() =>
                    e.is_dir
                      ? load(e.path)
                      : setSelected((s) => {
                          const next = { ...s };
                          if (next[e.path]) delete next[e.path];
                          else next[e.path] = e.name;
                          return next;
                        })
                  }
                  className="h-auto w-full justify-start gap-3 px-3 py-2 text-left"
                >
                  {e.is_dir ? (
                    <Folder className="shrink-0" />
                  ) : (
                    <FileText className="shrink-0 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{e.name}</span>
                  {!e.is_dir && <span className="text-sm text-muted-foreground">{sizeStr(e.size)}</span>}
                </Button>
              );
            })}
          {!loading && !error && shown.length === 0 && (
            <div className="py-10 text-center text-sm text-muted-foreground">Empty folder</div>
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-border px-4 py-3">
          <div className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{path}</div>
          {mode === "workspace" ? (
            <>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={() => onUseFolder(path)}>
                Use this folder
              </Button>
            </>
          ) : (
            <>
              <span className="text-sm text-muted-foreground">{chosen.length} selected</span>
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                disabled={chosen.length === 0}
                onClick={() =>
                  onAttach(
                    Object.entries(selected).map(([p, name]) => ({ path: p, name })),
                  )
                }
              >
                Attach {chosen.length || ""}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
