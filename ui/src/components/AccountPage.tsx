import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import {
  Check,
  Cloud,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Link2,
  Lock,
  Mail,
  MessageSquare,
  MessageSquareText,
  ShieldCheck,
  Terminal,
  Upload,
  UserRound,
  type LucideIcon,
} from "@/components/ui/icons";
import { Account, api } from "../api";
import ConnectedServersCard from "./ConnectedServersCard";
import { authClient, getSignedInAccount, sendEmailVerificationCode, verifyEmailCode } from "../auth";
import AgentAvatar from "./AgentAvatar";
import {
  createUserAvatarDataUrl,
  DEFAULT_USER_AVATAR_COLOR,
  DEFAULT_USER_AVATAR_STYLE,
  readUserAvatarPreset,
  USER_AVATAR_STYLES,
  UserAvatarStyle,
} from "./profileAvatars";
import { getFaceColorName, FACE_COLORS } from "./agentAvatars";

type Mode = "login" | "signup";
const GOOGLE_AUTH_UI_ENABLED = true;
const AUTH_FLOW_NODES = [
  { kind: "activity", activity: "sender", title: "YOU", message: "Review this change", x: 86, y: 74 },
  { kind: "agent", shape: "circle", role: "Planner", x: 104, y: 232, color: FACE_COLORS[0].value },
  { kind: "agent", shape: "triangle", role: "Builder", x: 270, y: 106, color: FACE_COLORS[2].value },
  { kind: "activity", activity: "permission", title: "Approval needed", message: "Allow terminal access?", x: 405, y: 224 },
  { kind: "activity", activity: "terminal", title: "crewbot_local_run_command", message: "git diff --stat", x: 286, y: 354 },
  { kind: "agent", shape: "diamond", role: "Coordinator", x: 455, y: 350, color: FACE_COLORS[5].value },
  { kind: "activity", activity: "browser", title: "Browser", message: "Check release notes", x: 592, y: 92 },
  { kind: "agent", shape: "star", role: "Reviewer", x: 612, y: 240, color: FACE_COLORS[7].value },
  { kind: "activity", activity: "response", title: "Builder", message: "Here’s the short summary.", x: 675, y: 352 },
] as const satisfies readonly AuthFlowNode[];
const AUTH_FLOW_EDGES = [
  { from: 0, to: 1, bend: -12 },
  { from: 1, to: 2, bend: -14 },
  { from: 2, to: 3, bend: 12 },
  { from: 3, to: 4, bend: 18 },
  { from: 3, to: 5, bend: -10 },
  { from: 4, to: 5, bend: -12 },
  { from: 5, to: 6, bend: -20 },
  { from: 6, to: 7, bend: 10 },
  { from: 7, to: 8, bend: 14 },
  { from: 2, to: 6, bend: -22 },
  { from: 8, to: 1, bend: 32 },
] as const;

type AuthFlowActivityKind = "sender" | "permission" | "terminal" | "browser" | "response";
type AuthFlowNode =
  | { kind: "agent"; shape: UserAvatarStyle; role: string; x: number; y: number; color: string }
  | { kind: "activity"; activity: AuthFlowActivityKind; title: string; message: string; x: number; y: number };
const AUTH_FLOW_SIZE = { width: 760, height: 420 } as const;
const AUTH_FLOW_ACTIVITY_FRAMES: Record<AuthFlowActivityKind, { width: number; height: number }> = {
  sender: { width: 154, height: 64 },
  permission: { width: 174, height: 140 },
  terminal: { width: 174, height: 88 },
  browser: { width: 184, height: 106 },
  response: { width: 166, height: 70 },
};
const AUTH_FLOW_AGENT_FRAME = 96;
const AUTH_FLOW_ACTIVITY_ICONS: Record<AuthFlowActivityKind, LucideIcon> = {
  sender: MessageSquare,
  permission: ShieldCheck,
  terminal: Terminal,
  browser: Globe,
  response: MessageSquareText,
};

function AuthFlowAnimation() {
  const flowPath = (from: number, to: number, bend: number) => {
    const source = AUTH_FLOW_NODES[from];
    const target = AUTH_FLOW_NODES[to];
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const distance = Math.hypot(dx, dy);
    const ux = dx / distance;
    const uy = dy / distance;
    const nx = -uy;
    const ny = ux;
    const insetFor = (node: AuthFlowNode) => {
      if (node.kind === "agent") return AUTH_FLOW_AGENT_FRAME / 2;
      const frame = AUTH_FLOW_ACTIVITY_FRAMES[node.activity];
      const xInset = frame.width / (2 * Math.max(Math.abs(ux), 0.0001));
      const yInset = frame.height / (2 * Math.max(Math.abs(uy), 0.0001));
      return Math.min(xInset, yInset);
    };
    const startX = source.x + ux * insetFor(source);
    const startY = source.y + uy * insetFor(source);
    const endX = target.x - ux * insetFor(target);
    const endY = target.y - uy * insetFor(target);
    const spanX = endX - startX;
    const spanY = endY - startY;
    const c1x = startX + spanX * 0.34 + nx * bend;
    const c1y = startY + spanY * 0.34 + ny * bend;
    const c2x = startX + spanX * 0.66 + nx * bend;
    const c2y = startY + spanY * 0.66 + ny * bend;
    return `M ${startX.toFixed(1)} ${startY.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`;
  };

  return (
    <div
      className="crewbot-auth-flow relative w-full max-w-[760px] shrink-0"
      role="img"
      aria-label="A wide, branching CrewBot workflow: a sender requests a review, agents coordinate, request permission to use tools, inspect a change in a terminal and browser, then return a response"
    >
      <div className="crewbot-auth-flow__canvas relative h-full w-full">
        <svg className="crewbot-auth-flow__links" viewBox={`0 0 ${AUTH_FLOW_SIZE.width} ${AUTH_FLOW_SIZE.height}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <marker id="crewbot-auth-flow-arrow" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M 0 1 L 7 4 L 0 7 z" />
            </marker>
          </defs>
          {AUTH_FLOW_EDGES.map((edge, index) => {
            const path = flowPath(edge.from, edge.to, edge.bend);
            return (
              <g key={`${edge.from}-${edge.to}`}>
                <path className="crewbot-auth-flow__track" d={path} markerEnd="url(#crewbot-auth-flow-arrow)" />
                <path
                  className="crewbot-auth-flow__pulse"
                  d={path}
                  style={{ animationDelay: `${-((index % 7) * 190)}ms` }}
                />
              </g>
            );
          })}
          <path
            className="crewbot-auth-flow__track crewbot-auth-flow__track--feedback"
            d={flowPath(8, 1, 178)}
            markerEnd="url(#crewbot-auth-flow-arrow)"
          />
          <path
            className="crewbot-auth-flow__pulse crewbot-auth-flow__pulse--feedback"
            d={flowPath(8, 1, 178)}
            style={{ animationDelay: "-530ms" }}
          />
        </svg>
        {AUTH_FLOW_NODES.map((node, index) => (
          node.kind === "agent" ? (
            <span
              key={`agent-${node.shape}`}
              className={`crewbot-auth-flow__node${node.shape === "diamond" ? " crewbot-auth-flow__node--hub" : ""}`}
              style={{ left: `${(node.x / AUTH_FLOW_SIZE.width) * 100}%`, top: `${(node.y / AUTH_FLOW_SIZE.height) * 100}%` }}
            >
              <AgentAvatar
                name={`CrewBot ${node.role}`}
                avatarStyle={node.shape}
                color={node.color}
                size={72}
                animated
                className="crewbot-auth-flow__avatar"
              />
              <span className="crewbot-auth-flow__agent-label">{node.role}</span>
            </span>
          ) : (() => {
            const ActivityIcon = AUTH_FLOW_ACTIVITY_ICONS[node.activity];
            const frame = AUTH_FLOW_ACTIVITY_FRAMES[node.activity];
            return (
              <div
                key={node.activity}
                className={`crewbot-auth-flow__activity crewbot-auth-flow__activity--${node.activity}`}
                style={{
                  left: `${(node.x / AUTH_FLOW_SIZE.width) * 100}%`,
                  top: `${(node.y / AUTH_FLOW_SIZE.height) * 100}%`,
                  width: `max(${Math.min(frame.width, 104)}px, ${(frame.width / AUTH_FLOW_SIZE.width) * 100}cqw)`,
                  minHeight: `max(${Math.min(frame.height, 56)}px, ${(frame.height / AUTH_FLOW_SIZE.width) * 100}cqw)`,
                }}
              >
                {node.activity === "sender" && (
                  <div className="crewbot-message-row crewbot-auth-flow__message-row">
                    <span className="crewbot-auth-flow__bubble-label"><ActivityIcon size={11} />{node.title}</span>
                    <Bubble variant="default" align="end" className="crewbot-auth-flow__bubble">
                      <BubbleContent className="crewbot-auth-flow__bubble-content">{node.message}</BubbleContent>
                    </Bubble>
                  </div>
                )}
                {node.activity === "response" && (
                  <div className="crewbot-message-row crewbot-auth-flow__message-row">
                    <span className="crewbot-auth-flow__bubble-label"><ActivityIcon size={11} />{node.title} · RESPONSE</span>
                    <Bubble variant="muted" align="start" className="crewbot-auth-flow__bubble">
                      <BubbleContent className="crewbot-auth-flow__bubble-content">{node.message}</BubbleContent>
                    </Bubble>
                  </div>
                )}
                {node.activity === "permission" && (
                  <div className="crewbot-auth-flow__approval">
                    <div className="crewbot-auth-flow__approval-heading">
                      <Badge variant="secondary"><ActivityIcon />{node.title}</Badge>
                    </div>
                    <p className="crewbot-auth-flow__approval-copy">Planner wants to use <code>crewbot_local_run_command</code></p>
                    <p className="crewbot-auth-flow__approval-detail">{node.message}</p>
                    <div className="crewbot-auth-flow__approval-actions">
                      <Button type="button" size="xs" variant="outline" disabled>Deny</Button>
                      <Button type="button" size="xs" disabled>Allow once</Button>
                    </div>
                  </div>
                )}
                {node.activity === "terminal" && (
                  <div className="crewbot-auth-flow__tool-card">
                    <div className="crewbot-auth-flow__tool-heading">
                      <span className="crewbot-auth-flow__tool-title"><ActivityIcon /> Tool call</span>
                      <Badge variant="outline">Done</Badge>
                    </div>
                    <pre className="crewbot-auth-flow__terminal-output"><span aria-hidden="true">$ </span>{node.message}</pre>
                  </div>
                )}
                {node.activity === "browser" && (
                  <div className="crewbot-auth-flow__browser-card">
                    <div className="crewbot-auth-flow__browser-heading">
                      <span className="crewbot-auth-flow__tool-title"><ActivityIcon /> {node.title}</span>
                      <Badge variant="secondary">Open</Badge>
                    </div>
                    <div className="crewbot-auth-flow__browser-preview">
                      <div className="crewbot-auth-flow__browser-url">crewbot.dev/releases/latest</div>
                      <p>{node.message}</p>
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ))}
      </div>
    </div>
  );
}

function authError(error: unknown, fallback: string): Error {
  if (error instanceof Error) return error;
  if (typeof error === "string" && error.trim()) return new Error(error);
  if (error && typeof error === "object" && "message" in error) {
    return new Error(String((error as { message: unknown }).message));
  }
  return new Error(fallback);
}

function blobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The optimized image could not be read."));
    reader.onload = () => {
      if (typeof reader.result !== "string") {
        reject(new Error("The optimized image could not be read."));
        return;
      }
      resolve(reader.result);
    };
    reader.readAsDataURL(blob);
  });
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function optimizeProfileImage(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file to upload.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Choose an image smaller than 12 MB.");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("CrewBot could not open that image. Try a PNG, JPEG, or WebP file.");
  }

  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image optimization is unavailable in this window.");
    const cropSize = Math.min(bitmap.width, bitmap.height);
    const cropX = (bitmap.width - cropSize) / 2;
    const cropY = (bitmap.height - cropSize) / 2;

    for (const edge of [256, 192, 160]) {
      canvas.width = edge;
      canvas.height = edge;
      context.clearRect(0, 0, edge, edge);
      context.drawImage(bitmap, cropX, cropY, cropSize, cropSize, 0, 0, edge, edge);
      for (const quality of [0.82, 0.72, 0.62, 0.52]) {
        const webp = await canvasBlob(canvas, "image/webp", quality);
        if (webp?.type === "image/webp" && webp.size <= 80 * 1024) return await blobAsDataUrl(webp);
      }
    }

    const edge = 160;
    canvas.width = edge;
    canvas.height = edge;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, edge, edge);
    context.drawImage(bitmap, cropX, cropY, cropSize, cropSize, 0, 0, edge, edge);
    const jpeg = await canvasBlob(canvas, "image/jpeg", 0.55);
    if (!jpeg || jpeg.size > 80 * 1024) {
      throw new Error("That image is still too large after compression. Choose a simpler image.");
    }
    return await blobAsDataUrl(jpeg);
  } finally {
    bitmap.close();
  }
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="size-4">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.39-4.55H24v9.02h12.92c-.58 2.96-2.25 5.47-4.73 7.16l7.64 5.92c4.46-4.12 7.15-10.18 7.15-17.55Z" />
      <path fill="#FBBC05" d="M10.54 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a23.9 23.9 0 0 0 0 21.56l7.98-6.19Z" />
      <path fill="#34A853" d="M24 48c6.47 0 11.91-2.13 15.88-5.8l-7.64-5.92c-2.13 1.43-4.85 2.28-8.24 2.28-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z" />
    </svg>
  );
}

export default function AccountPage({
  account,
  onAuth,
  onLogout,
}: {
  account: Account | null;
  onAuth: (account: Account) => void;
  onLogout: () => void;
}) {
  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [avatarStyle, setAvatarStyle] = useState<UserAvatarStyle>(DEFAULT_USER_AVATAR_STYLE);
  const [avatarColor, setAvatarColor] = useState<string>(DEFAULT_USER_AVATAR_COLOR);
  const [customImage, setCustomImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleLinking, setGoogleLinking] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [verificationSent, setVerificationSent] = useState(false);
  const [pendingEmailVerification, setPendingEmailVerification] = useState<Account | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const signInCancelled = useRef(false);
  const googleLinkCancelled = useRef(false);

  useEffect(() => {
    if (!account) return;
    setDisplayName(account.name || "");
    const preset = readUserAvatarPreset(account.image);
    setAvatarStyle(preset?.style || DEFAULT_USER_AVATAR_STYLE);
    setAvatarColor(preset?.color || DEFAULT_USER_AVATAR_COLOR);
    setCustomImage(preset ? null : account.image || null);
    setNotice("");
  }, [account?.id, account?.name, account?.image]);

  const previewImage = customImage || createUserAvatarDataUrl(avatarStyle, avatarColor);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!email.includes("@")) {
      setError("Enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Use a password with at least 8 characters.");
      return;
    }
    if (mode === "signup" && password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const name = displayName.trim() || email.split("@")[0] || "CrewBot user";
      const result = mode === "signup"
        ? await api.signup(
            email.trim(),
            password,
            name,
            createUserAvatarDataUrl(DEFAULT_USER_AVATAR_STYLE, DEFAULT_USER_AVATAR_COLOR),
          )
        : await api.login(email.trim(), password);
      setPassword("");
      setConfirm("");
      if (result.account.email_verified === false) {
        setPendingEmailVerification(result.account);
        setVerificationCode("");
        setVerificationSent(false);
        try {
          await sendEmailVerificationCode(result.account.email);
          setVerificationSent(true);
          setNotice(`A verification code was sent to ${result.account.email}. Enter it to finish signing in.`);
        } catch (verificationError) {
          setError(authError(verificationError, "A verification code could not be sent. Use the button below to retry.").message);
        }
        return;
      }
      onAuth(result.account);
    } catch (err) {
      setError(authError(err, "Sign-in failed. Please try again.").message);
    } finally {
      setBusy(false);
    }
  };

  const signInWithGoogle = async () => {
    setError("");
    setNotice("");
    setBusy(true);
    signInCancelled.current = false;
    let handoffState = "";
    try {
      if (!isTauri()) {
        const result = await authClient.signIn.social({
          provider: "google",
          callbackURL: window.location.href,
        });
        if (result.error) throw authError(result.error, "Google sign-in could not start.");
        return;
      }

      handoffState = crypto.randomUUID();
      await api.beginGoogleOAuthHandoff(handoffState);
      const { url: authorizationUrl } = await api.startGoogleOAuth(handoffState);
      if (!authorizationUrl) throw new Error("Google sign-in did not return a browser link.");

      await invoke("open_external_url", { url: authorizationUrl });
      setNotice("Finish Google sign-in in your browser, then return to CrewBot.");
      const deadline = Date.now() + 5 * 60 * 1000;
      while (!signInCancelled.current && Date.now() < deadline) {
        const handoff = await api.googleOAuthHandoff(handoffState);
        if (handoff.status === "completed" && handoff.account) {
          onAuth(handoff.account);
          return;
        }
        if (handoff.status === "expired") throw new Error("Google sign-in expired. Please try again.");
        await new Promise((resolve) => window.setTimeout(resolve, 500));
      }
      if (signInCancelled.current) throw new Error("Google sign-in was cancelled.");
      throw new Error("Google sign-in took too long. Please try again.");
    } catch (err) {
      setError(authError(err, "Google sign-in could not start.").message);
    } finally {
      if (handoffState) await api.cancelGoogleOAuthHandoff(handoffState).catch(() => undefined);
      setBusy(false);
    }
  };

  const cancelGoogleSignIn = () => {
    signInCancelled.current = true;
  };

  const connectGoogle = async () => {
    if (!account) return;
    setError("");
    setNotice("");
    setBusy(true);
    setGoogleLinking(true);
    googleLinkCancelled.current = false;
    let handoffState = "";
    try {
      if (account.auth_source === "neon") {
        const result = await authClient.linkSocial({
          provider: "google",
          callbackURL: window.location.href,
          disableRedirect: true,
        });
        if (result.error) throw authError(result.error, "Google could not be connected.");
        const authorizationUrl = result.data?.url;
        if (!authorizationUrl) throw new Error("Google linking did not return a browser link.");
        window.location.assign(authorizationUrl);
        return;
      }

      handoffState = crypto.randomUUID();
      const { url: authorizationUrl } = await api.startGoogleOAuthLink(handoffState);
      if (!authorizationUrl) throw new Error("Google linking did not return a browser link.");

      if (!isTauri()) {
        setNotice("Continue in your browser to connect Google.");
        window.location.assign(authorizationUrl);
        handoffState = "";
        return;
      }

      await invoke("open_external_url", { url: authorizationUrl });
      setNotice("Finish connecting Google in your browser, then return to CrewBot.");
      const deadline = Date.now() + 5 * 60 * 1000;
      while (!googleLinkCancelled.current && Date.now() < deadline) {
        const handoff = await api.googleOAuthHandoff(handoffState);
        if (handoff.status === "completed" && handoff.account) {
          if (!handoff.account.linked_providers?.includes("google")) {
            throw new Error("CrewBot could not confirm that Google was connected.");
          }
          onAuth(handoff.account);
          setNotice("Google is connected to your CrewBot account.");
          return;
        }
        if (handoff.status === "expired") {
          const current = await api.me().catch(() => null);
          if (current?.account.linked_providers?.includes("google")) {
            onAuth(current.account);
            setNotice("Google is connected to your CrewBot account.");
            return;
          }
          throw new Error("Google linking expired. Please try again.");
        }
        await new Promise((resolve) => window.setTimeout(resolve, 500));
      }
      if (googleLinkCancelled.current) throw new Error("Google linking was cancelled.");
      throw new Error("Google linking took too long. Please try again.");
    } catch (err) {
      const message = authError(err, "Google could not be connected.").message;
      if (/different email|email mismatch/i.test(message)) {
        setError("Choose the Google account that uses the same email address as this CrewBot account.");
      } else if (/already linked|already connected/i.test(message)) {
        setError("That Google account is already connected to another CrewBot account.");
      } else {
        setError(message);
      }
    } finally {
      if (handoffState) await api.cancelGoogleOAuthHandoff(handoffState).catch(() => undefined);
      setBusy(false);
      setGoogleLinking(false);
    }
  };

  const cancelGoogleLink = () => {
    googleLinkCancelled.current = true;
  };

  const sendVerificationCode = async (targetEmail = pendingEmailVerification?.email ?? account?.email) => {
    if (!targetEmail) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await sendEmailVerificationCode(targetEmail);
      setVerificationSent(true);
      setNotice(`A verification code was sent to ${targetEmail}.`);
    } catch (err) {
      setError(authError(err, "A verification code could not be sent.").message);
    } finally {
      setBusy(false);
    }
  };

  const verifyAccountEmail = async () => {
    const target = pendingEmailVerification ?? account;
    if (!target) return;
    const code = verificationCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the six-digit code from your email.");
      return;
    }
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await verifyEmailCode(target.email, code);
      const refreshed = target.auth_source === "neon"
        ? await getSignedInAccount()
        : (await api.me()).account;
      if (!refreshed?.email_verified) {
        throw new Error("The email service did not confirm verification yet. Try refreshing your account and checking the code.");
      }
      setVerificationCode("");
      setVerificationSent(false);
      setPendingEmailVerification(null);
      onAuth(refreshed);
      setNotice("Email verified. You can now connect Google.");
    } catch (err) {
      setError(authError(err, "That verification code could not be confirmed.").message);
    } finally {
      setBusy(false);
    }
  };

  const useDifferentAccount = async () => {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await api.logout();
      setPendingEmailVerification(null);
      setVerificationCode("");
      setVerificationSent(false);
    } catch (err) {
      setError(authError(err, "Sign-out failed. Please try again.").message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (account?.email_verified === false && !pendingEmailVerification) {
      void sendVerificationCode(account.email);
    }
  }, [account?.email, account?.email_verified, pendingEmailVerification]);

  const signOut = async () => {
    setError("");
    setBusy(true);
    try {
      if (account?.auth_source === "neon") {
        const result = await authClient.signOut();
        if (result.error) throw authError(result.error, "Sign-out failed. Please try again.");
      } else {
        await api.logout();
      }
      setEmail("");
      setPassword("");
      setConfirm("");
      onLogout();
    } catch (err) {
      setError(authError(err, "Sign-out failed. Please try again.").message);
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!account?.profile_sync_available) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const name = displayName.trim() || account.email.split("@")[0] || "CrewBot user";
      let updated: Account;
      if (account.auth_source === "neon") {
        const result = await authClient.updateUser({ name, image: previewImage });
        if (result.error) throw authError(result.error, "Your profile could not be saved.");
        const signedIn = await getSignedInAccount();
        if (!signedIn) throw new Error("Your CrewBot session ended before the profile could be confirmed.");
        updated = signedIn;
      } else {
        updated = (await api.updateProfile(name, previewImage)).account;
      }
      onAuth(updated);
      setNotice("Your profile is saved to your CrewBot account and will follow you to other devices.");
    } catch (err) {
      setError(authError(err, "Your profile could not be saved.").message);
    } finally {
      setBusy(false);
    }
  };

  const uploadImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");
    setNotice("");
    setBusy(true);
    try {
      setCustomImage(await optimizeProfileImage(file));
    } catch (err) {
      setError(authError(err, "That image could not be optimized.").message);
    } finally {
      setBusy(false);
    }
  };

  if (account) {
    const syncAvailable = account.profile_sync_available === true;
    return (
      <div className="flex h-full min-h-0 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1040px] space-y-6 px-6 py-7">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-xl font-semibold tracking-tight">Your profile</h2>
                <p className="text-sm text-muted-foreground">Make CrewBot feel like yours on every device.</p>
              </div>
              <Badge variant="secondary"><Check /> Signed in</Badge>
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
              <Card className="overflow-hidden">
                <CardHeader>
                  <CardTitle>Profile details</CardTitle>
                  <CardDescription>Your name and profile icon are saved with your CrewBot account.</CardDescription>
                </CardHeader>
                <CardContent>
                  {!syncAvailable && (
                    <Alert className="mb-5">
                      <ShieldCheck />
                      <AlertDescription>
                        This sign-in came from an earlier CrewBot version. Sign out and sign in again to enable profile syncing.
                      </AlertDescription>
                    </Alert>
                  )}
                  <form onSubmit={saveProfile} className="space-y-5">
                    <div className="grid gap-5 sm:grid-cols-[132px_minmax(0,1fr)]">
                      <div className="flex flex-col items-center gap-2 rounded-xl bg-gradient-to-br from-primary/10 via-accent/30 to-secondary/70 p-4">
                        {customImage ? (
                          <Avatar className="size-20 border-2 border-background shadow-lg">
                            <AvatarImage src={customImage} alt="Profile icon preview" />
                            <AvatarFallback><UserRound className="size-7" /></AvatarFallback>
                          </Avatar>
                        ) : (
                          <AgentAvatar
                            name={displayName || account.email}
                            color={avatarColor}
                            avatarStyle={avatarStyle}
                            size={80}
                            className="drop-shadow-[0_5px_9px_rgba(0,0,0,0.24)]"
                          />
                        )}
                        <span className="max-w-full truncate text-xs font-medium text-muted-foreground">
                          {displayName.trim() || account.email.split("@")[0]}
                        </span>
                      </div>

                      <div className="min-w-0 space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="profile-name">Display name</Label>
                          <InputGroup className="!h-[40px] !min-h-[40px] max-w-[560px] rounded-full">
                            <InputGroupAddon className="!h-[40px] w-[52px] shrink-0 !ml-0 !mr-0 !p-0 justify-center"><UserRound /></InputGroupAddon>
                            <InputGroupInput
                              id="profile-name"
                              className="!h-[40px] min-w-0 !pl-1 pr-4 text-sm"
                              value={displayName}
                              onChange={(event) => setDisplayName(event.target.value)}
                              placeholder="What should CrewBot call you?"
                              autoComplete="name"
                              maxLength={80}
                              disabled={!syncAvailable || busy}
                            />
                          </InputGroup>
                        </div>
                        <div className="space-y-1">
                          <Label>Email</Label>
                          <div className="flex h-9 items-center gap-2 rounded-md border border-input bg-muted/40 px-3 text-sm text-muted-foreground">
                            <Mail className="size-4" />
                            <span className="truncate">{account.email}</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <fieldset disabled={!syncAvailable || busy} className="space-y-3 disabled:opacity-60">
                      <legend className="text-sm font-medium">Choose an avatar</legend>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                        {USER_AVATAR_STYLES.map((option) => {
                          const selected = !customImage && avatarStyle === option.id;
                          return (
                            <button
                              key={option.id}
                              type="button"
                              onClick={() => {
                                setAvatarStyle(option.id);
                                setCustomImage(null);
                                setNotice("");
                              }}
                              aria-label={`Choose the ${option.name.toLowerCase()} profile shape`}
                              aria-pressed={selected}
                              className={`relative flex flex-col items-center gap-1.5 rounded-lg border p-2 transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-primary bg-accent/70 shadow-sm" : "border-border/70"}`}
                            >
                              <AgentAvatar
                                name={option.name + " profile"}
                                color={avatarColor}
                                avatarStyle={option.id}
                                size={48}
                                className="drop-shadow-sm"
                              />
                              {selected && <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full border border-background bg-primary text-primary-foreground"><Check className="size-2.5" /></span>}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>

                    <fieldset disabled={!syncAvailable || busy} className="space-y-2 disabled:opacity-60">
                      <legend className="text-sm font-medium">Choose a face color</legend>
                      <div className="flex flex-wrap gap-2">
                        {FACE_COLORS.map((option) => {
                          const selected = avatarColor === option.value && !customImage;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              aria-label={`Choose ${option.name} face color`}
                              aria-pressed={selected}
                              title={option.name}
                              onClick={() => {
                                setAvatarColor(option.value);
                                setCustomImage(null);
                                setNotice("");
                              }}
                              className={`flex size-7 items-center justify-center rounded-full border border-foreground/15 transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${selected ? "ring-2 ring-ring ring-offset-2 ring-offset-background" : ""}`}
                              style={{ backgroundColor: option.value }}
                            >
                              {selected && <Check className="size-3 text-white drop-shadow" />}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-xs text-muted-foreground">{customImage ? "Your uploaded image" : getFaceColorName(avatarColor)}</p>
                    </fieldset>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => fileInput.current?.click()}
                        disabled={!syncAvailable || busy}
                      >
                        <Upload /> Upload your image
                      </Button>
                      <input
                        ref={fileInput}
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        aria-label="Upload a profile image"
                        onChange={(event) => void uploadImage(event)}
                      />
                      <span className="text-xs text-muted-foreground">Square crop, 256 px max, compressed to under 80 KB.</span>
                    </div>

                    {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
                    {notice && <Alert><Check /><AlertDescription>{notice}</AlertDescription></Alert>}

                    <div className="flex justify-end border-t border-border/70 pt-4">
                      <Button type="submit" disabled={!syncAvailable || busy}>
                        {busy && <Loader2 className="animate-spin" />}
                        Save profile
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>

              <div className="space-y-4">
                {GOOGLE_AUTH_UI_ENABLED && (
                  <Card>
                    <CardHeader>
                      <CardTitle>Sign-in methods</CardTitle>
                      <CardDescription>Connect Google to use it with this CrewBot account.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                        <div className="flex items-center gap-2 text-sm font-medium"><GoogleMark /> Google</div>
                        <Badge variant={account.linked_providers?.includes("google") ? "secondary" : "outline"}>
                          {account.linked_providers?.includes("google") ? "Connected" : "Not connected"}
                        </Badge>
                      </div>
                      {!account.linked_providers?.includes("google") && (
                        account.email_verified === false ? (
                          <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3">
                            <p className="text-sm text-muted-foreground">
                              Verify this email before connecting Google. This protects the existing account from being claimed by someone else.
                            </p>
                            {verificationSent && (
                              <InputGroup className="h-10 rounded-lg">
                                <InputGroupInput
                                  aria-label="Email verification code"
                                  autoComplete="one-time-code"
                                  inputMode="numeric"
                                  maxLength={6}
                                  placeholder="6-digit code"
                                  value={verificationCode}
                                  onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                                  disabled={busy}
                                />
                              </InputGroup>
                            )}
                            <div className="flex flex-wrap gap-2">
                              <Button variant="outline" onClick={() => void sendVerificationCode()} disabled={busy} className="flex-1">
                                {busy && verificationSent ? <Loader2 className="animate-spin" /> : <Mail />}
                                {verificationSent ? "Resend code" : "Send verification code"}
                              </Button>
                              {verificationSent && (
                                <Button onClick={() => void verifyAccountEmail()} disabled={busy || verificationCode.length !== 6} className="flex-1">
                                  {busy ? <Loader2 className="animate-spin" /> : <Check />}
                                  Verify email
                                </Button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <Button variant="outline" onClick={() => void connectGoogle()} disabled={busy} className="w-full">
                            {googleLinking ? <Loader2 className="animate-spin" /> : <Link2 />}
                            Connect Google
                          </Button>
                        )
                      )}
                      {googleLinking && isTauri() && (
                        <Button variant="ghost" onClick={cancelGoogleLink} className="w-full">
                          Cancel Google linking
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2"><Cloud className="size-4 text-muted-foreground" />Account cloud sync</CardTitle>
                    <CardDescription>Account details and connected server links sync through CrewBot.</CardDescription>
                    <CardAction>
                      <Badge variant="outline" className="gap-1.5 whitespace-nowrap">
                        <span className={`size-1.5 rounded-full ${syncAvailable ? "bg-emerald-500" : "bg-muted-foreground"}`} />
                        {syncAvailable ? "Connected to CrewBot" : "Re-sign in to connect"}
                      </Badge>
                    </CardAction>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm">
                      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span>Name, email, profile icon, and server connection details stay with your account.</span>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Chats, provider keys, settings, and Agent setup remain on this computer.
                    </p>
                  </CardContent>
                </Card>

                <ConnectedServersCard accountId={account.id} />

                <Card>
                  <CardHeader>
                    <CardTitle>Signed in as</CardTitle>
                    <CardDescription className="break-all">{account.email}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Button variant="outline" onClick={() => void signOut()} disabled={busy} className="w-full">
                      {busy && <Loader2 className="animate-spin" />}
                      Sign out
                    </Button>
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-full w-full lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1.08fr)_minmax(440px,0.92fr)]">
      <section className="relative flex min-h-[248px] flex-col overflow-hidden bg-gradient-to-br from-primary via-primary/90 to-chart-4 p-6 text-primary-foreground sm:min-h-[280px] sm:p-8 lg:min-h-0 lg:p-10">
        <div className="pointer-events-none absolute -right-20 -top-20 size-64 rounded-full border border-white/15" />
        <div className="pointer-events-none absolute -bottom-24 -left-16 size-72 rounded-full border border-white/10" />
        <div className="relative flex shrink-0 items-center gap-2.5 text-sm font-semibold tracking-wide">
          <AgentAvatar
            name="CrewBot"
            size={32}
            animated
            className="rounded-lg border border-white/30 bg-slate-800 shadow-sm"
          />
          <span>CrewBot</span>
        </div>

        <div className="relative flex min-h-[142px] flex-1 flex-col items-center justify-center gap-1 py-3 sm:min-h-[170px] lg:min-h-0">
          <AuthFlowAnimation />
        </div>

        <div className="relative shrink-0 space-y-1.5">
          <h2 className="text-2xl font-semibold leading-tight tracking-tight">A clear space for your work.</h2>
          <p className="max-w-[420px] text-sm leading-relaxed text-primary-foreground/80">
            Chats, provider keys, settings, and Agent setup stay local.
          </p>
        </div>
      </section>

      <section className="flex min-h-full min-w-0 flex-col justify-center border-t border-border/70 bg-background px-5 py-5 sm:px-7 sm:py-6 lg:min-h-0 lg:border-l lg:border-t-0 lg:px-9 lg:py-5">
        <div className="mx-auto w-full max-w-[480px]">
          <div className="mb-4 space-y-1">
            <h2 className="text-xl font-semibold tracking-tight">
              {mode === "login" ? "Welcome back" : "Create your account"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {mode === "login" ? "Pick up where you left off." : "Set up your account to continue."}
            </p>
          </div>

          <div className="crewbot-workspace-tabs crewbot-auth-mode-tabs" role="group" aria-label="Account type">
            {(["login", "signup"] as Mode[]).map((nextMode) => (
              <button
                key={nextMode}
                type="button"
                aria-pressed={mode === nextMode}
                className={`crewbot-workspace-tab crewbot-auth-mode-tab ${mode === nextMode ? "is-selected" : ""}`}
                onClick={() => {
                  setMode(nextMode);
                  setError("");
                  setNotice("");
                }}
              >
                {nextMode === "login" ? "Sign in" : "Sign up"}
              </button>
            ))}
          </div>

          {pendingEmailVerification ? (
            <div className="space-y-4 rounded-xl border border-border bg-muted/40 p-4">
              <div className="space-y-1">
                <h3 className="text-base font-semibold">Verify your email to continue</h3>
                <p className="text-sm text-muted-foreground">
                  Enter the six-digit code sent to <span className="font-medium text-foreground">{pendingEmailVerification.email}</span>.
                </p>
              </div>
              {verificationSent && (
                <InputGroup className="crewbot-auth-field">
                  <InputGroupAddon className="crewbot-auth-field__icon"><Mail /></InputGroupAddon>
                  <InputGroupInput
                    aria-label="Email verification code"
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="6-digit code"
                    value={verificationCode}
                    onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                    disabled={busy}
                  />
                </InputGroup>
              )}
              {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
              {notice && <Alert><AlertDescription>{notice}</AlertDescription></Alert>}
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => void sendVerificationCode(pendingEmailVerification.email)} disabled={busy} className="flex-1">
                  {busy ? <Loader2 className="animate-spin" /> : <Mail />}
                  {verificationSent ? "Resend code" : "Send verification code"}
                </Button>
                {verificationSent && (
                  <Button type="button" onClick={() => void verifyAccountEmail()} disabled={busy || verificationCode.length !== 6} className="flex-1">
                    {busy ? <Loader2 className="animate-spin" /> : <Check />}
                    Verify and continue
                  </Button>
                )}
              </div>
              <Button type="button" variant="ghost" onClick={() => void useDifferentAccount()} disabled={busy} className="w-full">
                Use a different account
              </Button>
            </div>
          ) : GOOGLE_AUTH_UI_ENABLED && (
            <>
              <Button type="button" variant="outline" className="w-full" onClick={() => void signInWithGoogle()} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <GoogleMark />}
                Continue with Google
              </Button>
              {busy && isTauri() && (
                <Button type="button" variant="ghost" className="mt-2 w-full" onClick={cancelGoogleSignIn}>
                  Cancel Google sign-in
                </Button>
              )}

              <div className="my-4 flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                <span>or use email</span>
                <span className="h-px flex-1 bg-border" />
              </div>
            </>
          )}

          {!pendingEmailVerification && <form onSubmit={(event) => void submit(event)} className="crewbot-auth-form space-y-4">
            <div className={mode === "signup" ? "grid gap-4 sm:grid-cols-2" : "space-y-4"}>
              {mode === "signup" && (
                <div className="space-y-1.5">
                  <Label htmlFor="account-name">Name</Label>
                  <InputGroup className="crewbot-auth-field">
                    <InputGroupAddon className="crewbot-auth-field__icon"><UserRound /></InputGroupAddon>
                    <InputGroupInput
                      id="account-name"
                      className="crewbot-auth-field__input"
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
                      placeholder="Your name"
                      autoComplete="name"
                      maxLength={80}
                      disabled={busy}
                    />
                  </InputGroup>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="account-email">Email</Label>
                <InputGroup className="crewbot-auth-field">
                  <InputGroupAddon className="crewbot-auth-field__icon"><Mail /></InputGroupAddon>
                  <InputGroupInput
                    id="account-email"
                    className="crewbot-auth-field__input"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    disabled={busy}
                  />
                </InputGroup>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="account-password">Password</Label>
                <InputGroup className="crewbot-auth-field">
                  <InputGroupAddon className="crewbot-auth-field__icon"><Lock /></InputGroupAddon>
                  <InputGroupInput
                    id="account-password"
                    className="crewbot-auth-field__input"
                    type={passwordVisible ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    disabled={busy}
                  />
                  <InputGroupAddon align="inline-end" className="crewbot-auth-field__icon">
                    <InputGroupButton
                      aria-label={passwordVisible ? "Hide password" : "Show password"}
                      aria-pressed={passwordVisible}
                      title={passwordVisible ? "Hide password" : "Show password"}
                      disabled={busy}
                      onClick={() => setPasswordVisible((visible) => !visible)}
                    >
                      {passwordVisible ? <EyeOff /> : <Eye />}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </div>
              {mode === "signup" && (
                <div className="space-y-1.5">
                  <Label htmlFor="account-confirm">Repeat password</Label>
                  <InputGroup className="crewbot-auth-field">
                    <InputGroupAddon className="crewbot-auth-field__icon"><Check /></InputGroupAddon>
                    <InputGroupInput
                      id="account-confirm"
                      className="crewbot-auth-field__input"
                      type="password"
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      placeholder="Same password again"
                      autoComplete="new-password"
                      disabled={busy}
                    />
                  </InputGroup>
                </div>
              )}
            </div>

            {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
            {notice && <Alert><AlertDescription>{notice}</AlertDescription></Alert>}

            <Button type="submit" disabled={busy} className="crewbot-auth-submit w-full">
              {busy && <Loader2 className="animate-spin" />}
              {mode === "login" ? "Sign in with email" : "Create account"}
            </Button>
          </form>}
        </div>
      </section>
    </div>
  );
}
