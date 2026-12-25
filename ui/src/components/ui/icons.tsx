import { useEffect, useRef, type ComponentType, type ElementType, type HTMLAttributes } from "react";
import {
  ArrowDownIcon as AnimatedArrowDown,
  ArrowLeftIcon as AnimatedArrowLeft,
  ArrowRightIcon as AnimatedArrowRight,
  ArrowUpRightIcon as AnimatedArrowUpRight,
  AttachFileIcon as AnimatedAttachFile,
  AudioLinesIcon as AnimatedAudioLines,
  BookTextIcon as AnimatedBookText,
  BotIcon as AnimatedBot,
  BadgeAlertIcon as AnimatedBadgeAlert,
  CheckIcon as AnimatedCheck,
  ChevronDownIcon as AnimatedChevronDown,
  ChevronRightIcon as AnimatedChevronRight,
  ChevronUpIcon as AnimatedChevronUp,
  CircleCheckIcon as AnimatedCircleCheck,
  CircleDashedIcon as AnimatedCircleDashed,
  ClockIcon as AnimatedClock,
  CloudCogIcon as AnimatedCloud,
  CompassIcon as AnimatedCompass,
  CopyIcon as AnimatedCopy,
  CursorClickIcon as AnimatedCursorClick,
  DatabaseIcon as AnimatedDatabase,
  DeleteIcon as AnimatedDelete,
  DownloadIcon as AnimatedDownload,
  EarthIcon as AnimatedEarth,
  EyeIcon as AnimatedEye,
  EyeOffIcon as AnimatedEyeOff,
  FileTextIcon as AnimatedFileText,
  FolderOpenIcon as AnimatedFolderOpen,
  HomeIcon as AnimatedHome,
  KeyIcon as AnimatedKey,
  LaptopMinimalCheckIcon as AnimatedLaptop,
  LayersIcon as AnimatedLayers,
  LinkIcon as AnimatedLink,
  FolderCodeIcon as AnimatedFolderCode,
  CartIcon as AnimatedCart,
  LoaderCircleIcon as AnimatedLoader,
  LockIcon as AnimatedLock,
  MailboxIcon as AnimatedMailbox,
  MenuIcon as AnimatedMenu,
  MessageSquareIcon as AnimatedMessageSquare,
  MessageSquareMoreIcon as AnimatedMessageSquareMore,
  MicIcon as AnimatedMic,
  MicOffIcon as AnimatedMicOff,
  MinimizeIcon as AnimatedMinimize,
  MonitorCheckIcon as AnimatedMonitor,
  PanelLeftCloseIcon as AnimatedPanelLeftClose,
  PanelLeftOpenIcon as AnimatedPanelLeftOpen,
  PanelRightOpenIcon as AnimatedPanelRightOpen,
  PauseIcon as AnimatedPause,
  PenToolIcon as AnimatedPenTool,
  PlayIcon as AnimatedPlay,
  PlugZapIcon as AnimatedPlug,
  PlusIcon as AnimatedPlus,
  RefreshCwIcon as AnimatedRefresh,
  RocketIcon as AnimatedRocket,
  RotateCcwIcon as AnimatedRotateCcw,
  RotateCwIcon as AnimatedRotateCw,
  ScanTextIcon as AnimatedScanText,
  SearchIcon as AnimatedSearch,
  SendIcon as AnimatedSend,
  SettingsIcon as AnimatedSettings,
  ShieldCheckIcon as AnimatedShieldCheck,
  SlidersHorizontalIcon as AnimatedSlidersHorizontal,
  SparklesIcon as AnimatedSparkles,
  SunDimIcon as AnimatedSunDim,
  TerminalIcon as AnimatedTerminal,
  UploadIcon as AnimatedUpload,
  UserIcon as AnimatedUser,
  UsersIcon as AnimatedUsers,
  UsersRoundIcon as AnimatedUsersRound,
  WorkflowIcon as AnimatedWorkflow,
  XIcon as AnimatedX,
  ZapIcon as AnimatedZap,
} from "lucide-animated";

type IconProps = HTMLAttributes<HTMLDivElement> & {
  size?: number;
  animateOnHover?: boolean;
  animateWhenOpen?: boolean;
  strokeWidth?: number;
};

type AnimatedIconComponent = ElementType<any>;
type AnimatedIconHandle = {
  startAnimation: () => void;
  stopAnimation: () => void;
};

export type LucideIcon = ComponentType<IconProps>;

function sizeFromClasses(className = "") {
  const match = className.match(/(?:^|\s)size-(\d+(?:\.\d+)?)(?:\s|$)/);
  return match ? Number(match[1]) * 4 : undefined;
}

function icon(Component: AnimatedIconComponent, extraClass = ""): LucideIcon {
  function AnimatedIcon({
    size,
    className = "",
    animateOnHover = true,
    animateWhenOpen = false,
    strokeWidth: _strokeWidth,
    ...props
  }: IconProps) {
    const renderedSize = size ?? sizeFromClasses(className) ?? 16;
    const hoverRootRef = useRef<HTMLSpanElement>(null);
    const animationRef = useRef<AnimatedIconHandle>(null);

    useEffect(() => {
      const root = hoverRootRef.current;
      if (!root) return;

      const target = root.closest<HTMLElement>("button, [role='button'], [data-icon-hover]") ?? root;
      const start = () => animationRef.current?.startAnimation();
      const stop = () => animationRef.current?.stopAnimation();
      const isOpen = () => target.getAttribute("aria-expanded") === "true"
        || target.hasAttribute("data-popup-open")
        || target.getAttribute("data-menu-open") === "true"
        || target.getAttribute("data-state") === "open";
      const syncOpenState = () => isOpen() ? start() : stop();
      if (animateOnHover) {
        target.addEventListener("mouseenter", start);
        target.addEventListener("mouseleave", stop);
        target.addEventListener("focusin", start);
        target.addEventListener("focusout", stop);
      }
      if (animateWhenOpen) {
        const observer = new MutationObserver(syncOpenState);
        observer.observe(target, {
          attributes: true,
          attributeFilter: ["aria-expanded", "data-popup-open", "data-menu-open", "data-state"],
        });
        syncOpenState();
        return () => {
          observer.disconnect();
          target.removeEventListener("mouseenter", start);
          target.removeEventListener("mouseleave", stop);
          target.removeEventListener("focusin", start);
          target.removeEventListener("focusout", stop);
        };
      }

      return () => {
        target.removeEventListener("mouseenter", start);
        target.removeEventListener("mouseleave", stop);
        target.removeEventListener("focusin", start);
        target.removeEventListener("focusout", stop);
      };
    }, []);

    return (
      <span ref={hoverRootRef} className="crewbot-icon-hover-proxy">
        <Component
          {...props}
          ref={animationRef}
          className={`crewbot-animated-icon${extraClass ? ` ${extraClass}` : ""}${className ? ` ${className}` : ""}`}
          size={renderedSize}
          animateOnHover={false}
        />
      </span>
    );
  }

  AnimatedIcon.displayName = "AnimatedLucideIcon";
  return AnimatedIcon;
}

export const ArrowDown = icon(AnimatedArrowDown);
export const ArrowLeft = icon(AnimatedArrowLeft);
export const ArrowRight = icon(AnimatedArrowRight);
export const AudioLines = icon(AnimatedAudioLines);
export const BookOpen = icon(AnimatedBookText);
export const Bot = icon(AnimatedBot);
export const Check = icon(AnimatedCheck);
export const CheckIcon = Check;
export const ChevronDown = icon(AnimatedChevronDown);
export const ChevronDownIcon = ChevronDown;
export const ChevronRight = icon(AnimatedChevronRight);
export const ChevronRightIcon = ChevronRight;
export const ChevronUp = icon(AnimatedChevronUp);
export const ChevronUpIcon = ChevronUp;
export const Circle = icon(AnimatedCircleDashed);
export const CircleCheck = icon(AnimatedCircleCheck);
export const CircleX = icon(AnimatedX);
export const Clock3 = icon(AnimatedClock);
export const Cloud = icon(AnimatedCloud);
export const Code = icon(AnimatedTerminal);
export const Code2 = icon(AnimatedFolderCode);
export const Compass = icon(AnimatedCompass);
export const Copy = icon(AnimatedCopy);
export const Download = icon(AnimatedDownload);
export const Eraser = icon(AnimatedDelete);
export const ExternalLink = icon(AnimatedArrowUpRight);
export const Eye = icon(AnimatedEye);
export const EyeOff = icon(AnimatedEyeOff);
export const FileText = icon(AnimatedFileText);
export const Folder = icon(AnimatedFolderOpen);
export const FolderOpen = icon(AnimatedFolderOpen);
export const Home = icon(AnimatedHome);
export const Globe = icon(AnimatedEarth);
export const Globe2 = icon(AnimatedEarth);
export const KeyRound = icon(AnimatedKey);
export const Laptop = icon(AnimatedLaptop);
export const Layers = icon(AnimatedLayers);
export const Lightbulb = icon(AnimatedSunDim);
export const Link2 = icon(AnimatedLink);
export const Loader2 = icon(AnimatedLoader);
export const LoaderCircle = icon(AnimatedLoader);
export const Lock = icon(AnimatedLock);
export const Mail = icon(AnimatedMailbox);
export const MessageSquare = icon(AnimatedMessageSquare);
export const MessageSquareText = icon(AnimatedMessageSquareMore);
export const MessagesSquare = icon(AnimatedMessageSquareMore);
export const Mic = icon(AnimatedMic);
export const MicOff = icon(AnimatedMicOff);
export const Minus = icon(AnimatedMinimize);
export const Monitor = icon(AnimatedMonitor);
export const MonitorUp = icon(AnimatedMonitor);
export const MoreHorizontal = icon(AnimatedMenu);
export const MousePointer2 = icon(AnimatedCursorClick);
export const Palette = icon(AnimatedSlidersHorizontal);
export const PanelLeftClose = icon(AnimatedPanelLeftClose);
export const PanelLeftOpen = icon(AnimatedPanelLeftOpen);
export const PanelRightClose = icon(AnimatedPanelLeftClose, "crewbot-animated-icon--flipped");
export const PanelRightOpen = icon(AnimatedPanelRightOpen);
export const Paperclip = icon(AnimatedAttachFile);
export const Pencil = icon(AnimatedPenTool);
export const Play = icon(AnimatedPlay);
export const Plug = icon(AnimatedPlug);
export const Plus = icon(AnimatedPlus);
export const RefreshCw = icon(AnimatedRefresh);
export const Rocket = icon(AnimatedRocket);
export const RotateCcw = icon(AnimatedRotateCcw);
export const RotateCw = icon(AnimatedRotateCw);
export const Search = icon(AnimatedSearch);
export const Send = icon(AnimatedSend);
export const Server = icon(AnimatedDatabase);
export const Save: LucideIcon = ({ size = 16, className = "", ...props }) => (
  <span {...props} className={`crewbot-icon-hover-proxy ${className}`}>
    <svg
      aria-hidden="true"
      className="crewbot-animated-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
      <path d="M17 21v-8H7v8" />
      <path d="M7 3v5h8" />
    </svg>
  </span>
);
export const Settings = icon(AnimatedSettings);
export const ShieldAlert = icon(AnimatedBadgeAlert);
export const ShieldCheck = icon(AnimatedShieldCheck);
export const Sparkles = icon(AnimatedSparkles);
export const Square = icon(AnimatedPause);
export const Store = icon(AnimatedCart);
export const Target = icon(AnimatedScanText);
export const Terminal = icon(AnimatedTerminal);
export const Trash2 = icon(AnimatedDelete);
export const Unplug = icon(AnimatedPlug);
export const Upload = icon(AnimatedUpload);
export const UserRound = icon(AnimatedUser);
export const Users = icon(AnimatedUsers);
export const UsersRound = icon(AnimatedUsersRound);
export const Workflow = icon(AnimatedWorkflow);
export const X = icon(AnimatedX);
export const Zap = icon(AnimatedZap);
