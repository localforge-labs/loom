import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Mic, MicOff, MonitorUp, Paperclip, Plus, Send, Square } from "@/components/ui/icons";
import { Agent } from "../api";
import AgentAvatar from "./AgentAvatar";
import { Button } from "./ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "./ui/input-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

type Attachment = { path: string; name: string };
type DraftSeed = { id: number; text: string };

type SpeechRecognitionResultLike = {
  [index: number]: { transcript: string };
};
type SpeechRecognitionResultsLike = {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
};
type SpeechRecognitionEventLike = { results: SpeechRecognitionResultsLike };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
};

const MessageComposer = memo(function MessageComposer({
  agents,
  selectedAgent,
  teamMode,
  teamIds,
  attachments,
  inputRef,
  busy,
  enterToSend,
  seed,
  onSeedApplied,
  onAttach,
  onSend,
  onStop,
  onShareScreen,
  screenShareDisabled,
  screenSharing,
}: {
  agents: Agent[];
  selectedAgent?: Agent;
  teamMode: boolean;
  teamIds: string[];
  attachments: Attachment[];
  inputRef: RefObject<HTMLTextAreaElement | null>;
  busy: boolean;
  enterToSend: boolean;
  seed: DraftSeed | null;
  onSeedApplied: (id: number) => void;
  onAttach: () => void;
  onSend: (text: string, selectedMentionAgentId: string | null, clearDraft: () => void) => void;
  onStop: () => void;
  onShareScreen: () => void;
  screenShareDisabled: boolean;
  screenSharing: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStart, setMentionStart] = useState<number | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mentionAgentId, setMentionAgentId] = useState<string | null>(null);
  const [voiceListening, setVoiceListening] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const voiceDraftRef = useRef("");

  const mentionAgents = useMemo(
    () => teamMode ? agents.filter((agent) => teamIds.includes(agent.id)) : agents,
    [agents, teamIds, teamMode],
  );
  const mentionChoices = mentionQuery === null
    ? []
    : mentionAgents.filter((agent) => agent.name.toLocaleLowerCase().includes(mentionQuery.toLocaleLowerCase()));
  const emptyComposer = !draft.trim() && attachments.length === 0 && !composerExpanded && !busy;
  const messagePlaceholder = teamMode
    ? "Message the team — routed to the right Agent, or @mention one…"
    : `Message ${selectedAgent?.name || "your Agent"}…`;

  const attachmentMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button type="button" variant="ghost" size="icon-sm" title="Add to message" aria-label="Add to message"><Plus /></Button>}
      />
      <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-52">
        <DropdownMenuItem onClick={onAttach}>
          <Paperclip /> Attach files
        </DropdownMenuItem>
        <DropdownMenuItem disabled={screenShareDisabled} onClick={onShareScreen}>
          <MonitorUp /> {screenSharing ? "Stop screen sharing" : "Share screen"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const toggleVoiceInput = () => {
    if (voiceListening) {
      recognitionRef.current?.stop();
      setVoiceListening(false);
      return;
    }
    const voiceWindow = window as SpeechRecognitionWindow;
    const Recognition = voiceWindow.SpeechRecognition || voiceWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setVoiceError("Voice input is unavailable in this webview. You can keep typing here.");
      return;
    }
    setVoiceError("");
    const recognition = new Recognition();
    voiceDraftRef.current = draft.trimEnd();
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const transcript = Array.from({ length: event.results.length }, (_, index) =>
        event.results[index][0]?.transcript || "",
      ).join("").trim();
      const prefix = voiceDraftRef.current;
      setDraft(`${prefix}${prefix && transcript ? " " : ""}${transcript}`);
    };
    recognition.onerror = (event) => {
      setVoiceListening(false);
      setVoiceError(event.error === "not-allowed"
        ? "Microphone access was denied. Allow it in CrewBot's webview settings or keep typing."
        : "Voice input stopped. You can keep typing here.");
    };
    recognition.onend = () => {
      setVoiceListening(false);
      recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setVoiceListening(true);
    } catch {
      recognitionRef.current = null;
      setVoiceListening(false);
      setVoiceError("Voice input could not start. Check microphone access or keep typing.");
    }
  };

  const voiceButton = selectedAgent?.is_special ? (
    <InputGroupButton
      variant={voiceListening ? "secondary" : "ghost"}
      size="icon-sm"
      onClick={toggleVoiceInput}
      disabled={busy}
      title={voiceListening ? "Stop voice input" : "Dictate with your browser's speech service"}
      aria-label={voiceListening ? "Stop voice input" : "Start voice input"}
      aria-pressed={voiceListening}
    >
      {voiceListening ? <MicOff /> : <Mic />}
    </InputGroupButton>
  ) : null;

  const sendButton = busy ? (
    <InputGroupButton type="button" variant="default" size="icon-sm" onClick={onStop} title="Stop" aria-label="Stop">
      <Square />
    </InputGroupButton>
  ) : (
    <InputGroupButton
      type="button"
      variant="default"
      size="icon-sm"
      onClick={() => onSend(draft, mentionAgentId, clearDraft)}
      disabled={(!draft.trim() && attachments.length === 0) || busy}
      title="Send"
      aria-label="Send"
    >
      <Send />
    </InputGroupButton>
  );

  useEffect(() => {
    if (!seed) return;
    setDraft(seed.text);
    onSeedApplied(seed.id);
  }, [seed, onSeedApplied]);

  useEffect(() => {
    const textarea = inputRef.current;
    if (!textarea) return;
    const resize = () => {
      textarea.style.height = "0px";
      const contentHeight = textarea.scrollHeight;
      textarea.style.height = `${Math.min(contentHeight, 220)}px`;
      const expanded = contentHeight > 48;
      setComposerExpanded((current) => current === expanded ? current : expanded);
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [draft, inputRef]);

  useEffect(() => () => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
  }, []);

  const clearDraft = () => {
    setDraft("");
    setMentionQuery(null);
    setMentionStart(null);
    setMentionAgentId(null);
  };

  const selectMention = (agent: Agent) => {
    if (mentionStart === null) return;
    const before = draft.slice(0, mentionStart);
    const caret = inputRef.current?.selectionStart ?? draft.length;
    const after = draft.slice(caret);
    const insertion = `@${agent.name} `;
    const next = `${before}${insertion}${after}`;
    setDraft(next);
    setMentionQuery(null);
    setMentionStart(null);
    setMentionIndex(0);
    setMentionAgentId(agent.id);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(before.length + insertion.length, before.length + insertion.length);
    });
  };

  return (
    <div>
      <InputGroup className={`crewbot-chat-composer ${emptyComposer ? "crewbot-chat-composer--empty" : ""} ${composerExpanded ? "crewbot-chat-composer--expanded rounded-2xl items-end" : "rounded-full items-center"}`}>
        <InputGroupAddon align="inline-start" className={`!ml-0 !mr-0 !p-0 w-[52px] shrink-0 justify-center ${composerExpanded ? "self-end" : "self-center"}`}>
          {attachmentMenu}
        </InputGroupAddon>
        {mentionQuery !== null && mentionChoices.length > 0 && (
          <div
            className="cn-menu-target cn-menu-translucent absolute bottom-[calc(100%+0.5rem)] left-12 z-50 max-h-80 w-72 overflow-x-hidden overflow-y-auto rounded-lg border border-border/70 bg-popover/90 p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10 backdrop-blur-md"
            role="listbox"
            aria-label="Mention an Agent"
          >
            {mentionChoices.map((agent, index) => (
              <Button
                key={agent.id}
                type="button"
                role="option"
                aria-selected={index === mentionIndex}
                variant="ghost"
                size="sm"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectMention(agent)}
                className="h-auto w-full justify-start gap-1.5 rounded-md px-1.5 py-1 text-left text-sm aria-selected:bg-accent aria-selected:text-accent-foreground"
              >
                <AgentAvatar
                  name={agent.name}
                  color={agent.color}
                  avatarStyle={agent.avatar_style}
                  size={22}
                />
                <span className="min-w-0 flex-1 truncate text-left">{agent.name}</span>
              </Button>
            ))}
          </div>
        )}
        <InputGroupTextarea
          ref={inputRef}
          className="min-h-8 min-w-0 self-center !px-1 py-1.5 leading-5"
          value={draft}
          onFocus={() => setComposerFocused(true)}
          onBlur={() => setComposerFocused(false)}
          onChange={(event) => {
            const value = event.target.value;
            const caret = event.target.selectionStart;
            setDraft(value);
            const match = value.slice(0, caret).match(/(?:^|\s)@([^\n@]*)$/);
            if (match) {
              setMentionStart(caret - match[1].length - 1);
              setMentionQuery(match[1]);
              setMentionIndex(0);
            } else {
              setMentionQuery(null);
              setMentionStart(null);
            }
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (mentionQuery !== null && mentionChoices.length > 0) {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                setMentionIndex((index) => event.key === "ArrowDown"
                  ? (index + 1) % mentionChoices.length
                  : (index - 1 + mentionChoices.length) % mentionChoices.length);
                return;
              }
              if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey)) {
                event.preventDefault();
                selectMention(mentionChoices[mentionIndex]);
                return;
              }
              if (event.key === "Escape") {
                event.preventDefault();
                setMentionQuery(null);
                return;
              }
            }
            if (event.key === "Enter" && !event.shiftKey && enterToSend) {
              event.preventDefault();
              if (!busy && (draft.trim() || attachments.length > 0)) {
                onSend(draft, mentionAgentId, clearDraft);
              }
            }
          }}
          rows={1}
          placeholder={messagePlaceholder}
        />
        <InputGroupAddon align="inline-end" className={`!ml-0 !mr-0 !p-0 min-w-[52px] shrink-0 justify-center gap-1 pr-2 ${composerExpanded ? "self-end" : "self-center"}`}>
          {voiceButton}
          {sendButton}
        </InputGroupAddon>
      </InputGroup>
      {voiceError && (
        <p className="mt-2 text-right text-xs text-muted-foreground" role="status" aria-live="polite">
          {voiceError}
        </p>
      )}
    </div>
  );
});

export default MessageComposer;
