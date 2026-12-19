import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "@/components/ui/icons";

function Pre({ children }: any) {
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const text = ref.current?.innerText ?? "";
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {}
  };
  return (
    <div className="group relative">
      <Button
        variant="ghost"
        size="sm"
        onClick={copy}
        className="absolute right-2 top-2 z-10 opacity-0 group-hover:opacity-100"
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
        {copied ? "Copied" : "Copy"}
      </Button>
      <pre ref={ref} className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-4 text-sm">{children}</pre>
    </div>
  );
}

export default function Markdown({ text }: { text: string }) {
  return (
    <div className="space-y-4 break-words text-sm leading-7 [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-4 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:text-lg [&_h3]:font-semibold [&_hr]:border-border [&_li]:ml-5 [&_ol]:list-decimal [&_pre]:my-4 [&_ul]:list-disc [&_table]:w-full [&_table]:border-collapse [&_th]:bg-muted [&_th]:font-medium [&_th]:text-left [&_td]:text-left [&_th]:p-2 [&_td]:p-2 [&_th]:border [&_td]:border">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{ pre: Pre as any }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
