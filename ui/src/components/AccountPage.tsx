import { useEffect, useRef, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import {
  Check,
  Cloud,
  Eye,
  EyeOff,
  Loader2,
  Link2,
  Lock,
  Mail,
  ShieldCheck,
  Upload,
  UserRound,
} from "@/components/ui/icons";
import { Account, api } from "../api";
import ConnectedServersCard from "./ConnectedServersCard";
import { authClient, getSignedInAccount } from "../auth";
import AgentAvatar from "./AgentAvatar";
import {
  createUserAvatarDataUrl,
  DEFAULT_USER_AVATAR_COLOR,
  DEFAULT_USER_AVATAR_STYLE,
  readUserAvatarPreset,
  USER_AVATAR_STYLES,
  UserAvatarStyle,
} from "./profileAvatars";
import { getYarnColorName, YARN_COLORS } from "./agentAvatars";

type Mode = "login" | "signup";
const GOOGLE_AUTH_UI_ENABLED = false;
const AUTH_FACE_ORBITS = [
  { rotation: 0, phase: -Math.PI / 2, direction: 1 },
  { rotation: Math.PI / 3, phase: 0, direction: 1 },
  { rotation: -Math.PI / 3, phase: Math.PI, direction: 1 },
  { rotation: 0, phase: Math.PI / 2, direction: 1 },
] as const;
const AUTH_ORBIT_DURATION_MS = 36_000;
const AUTH_ORBIT_FLATTENING = 0.46;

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
    throw new Error("Loom could not open that image. Try a PNG, JPEG, or WebP file.");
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
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const authArtRef = useRef<HTMLDivElement | null>(null);
  const authFaceRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const signInCancelled = useRef(false);
  const googleLinkCancelled = useRef(false);

  useEffect(() => {
    const art = authArtRef.current;
    if (!art) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frameId = 0;
    let startTime: number | null = null;

    const positionFaces = (elapsedMs: number) => {
      const { width, height } = art.getBoundingClientRect();
      if (!width || !height) return;
      const radiusX = width / 2;
      const radiusY = height / 2;

      AUTH_FACE_ORBITS.forEach((orbit, index) => {
        const face = authFaceRefs.current[index];
        if (!face) return;

        const angle = orbit.phase + (elapsedMs / AUTH_ORBIT_DURATION_MS) * Math.PI * 2 * orbit.direction;
        const localX = radiusX * Math.cos(angle);
        const localY = radiusY * AUTH_ORBIT_FLATTENING * Math.sin(angle);
        const cos = Math.cos(orbit.rotation);
        const sin = Math.sin(orbit.rotation);
        const x = localX * cos - localY * sin;
        const y = localX * sin + localY * cos;
        const behind = Math.sin(angle) < 0;

        face.style.transform = "translate(-50%, -50%) translate(" + x + "px, " + y + "px) scale(" + (behind ? 0.94 : 1) + ")";
        face.style.zIndex = behind ? "5" : "20";
      });
    };

    const animate = (time: number) => {
      if (reducedMotion.matches) {
        positionFaces(0);
        frameId = 0;
        return;
      }
      startTime ??= time;
      positionFaces(time - startTime);
      frameId = window.requestAnimationFrame(animate);
    };

    const restartMotion = () => {
      window.cancelAnimationFrame(frameId);
      frameId = 0;
      startTime = null;
      positionFaces(0);
      if (!reducedMotion.matches) frameId = window.requestAnimationFrame(animate);
    };

    restartMotion();
    reducedMotion.addEventListener("change", restartMotion);
    return () => {
      window.cancelAnimationFrame(frameId);
      reducedMotion.removeEventListener("change", restartMotion);
    };
  }, []);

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
      const name = displayName.trim() || email.split("@")[0] || "Loom user";
      const result = mode === "signup"
        ? await api.signup(
            email.trim(),
            password,
            name,
            createUserAvatarDataUrl(DEFAULT_USER_AVATAR_STYLE, DEFAULT_USER_AVATAR_COLOR),
          )
        : await api.login(email.trim(), password);
      onAuth(result.account);
      setPassword("");
      setConfirm("");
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
      setNotice("Finish Google sign-in in your browser, then return to Loom.");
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
      setNotice("Finish connecting Google in your browser, then return to Loom.");
      const deadline = Date.now() + 5 * 60 * 1000;
      while (!googleLinkCancelled.current && Date.now() < deadline) {
        const handoff = await api.googleOAuthHandoff(handoffState);
        if (handoff.status === "completed" && handoff.account) {
          if (!handoff.account.linked_providers?.includes("google")) {
            throw new Error("Loom could not confirm that Google was connected.");
          }
          onAuth(handoff.account);
          setNotice("Google is connected to your Loom account.");
          return;
        }
        if (handoff.status === "expired") {
          const current = await api.me().catch(() => null);
          if (current?.account.linked_providers?.includes("google")) {
            onAuth(current.account);
            setNotice("Google is connected to your Loom account.");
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
        setError("Choose the Google account that uses the same email address as this Loom account.");
      } else if (/already linked|already connected/i.test(message)) {
        setError("That Google account is already connected to another Loom account.");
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
      const name = displayName.trim() || account.email.split("@")[0] || "Loom user";
      let updated: Account;
      if (account.auth_source === "neon") {
        const result = await authClient.updateUser({ name, image: previewImage });
        if (result.error) throw authError(result.error, "Your profile could not be saved.");
        const signedIn = await getSignedInAccount();
        if (!signedIn) throw new Error("Your Loom session ended before the profile could be confirmed.");
        updated = signedIn;
      } else {
        updated = (await api.updateProfile(name, previewImage)).account;
      }
      onAuth(updated);
      setNotice("Your profile is saved to your Loom account and will follow you to other devices.");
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
                <p className="text-sm text-muted-foreground">Make Loom feel like yours on every device.</p>
              </div>
              <Badge variant="secondary"><Check /> Signed in</Badge>
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
              <Card className="overflow-hidden">
                <CardHeader>
                  <CardTitle>Profile details</CardTitle>
                  <CardDescription>Your name and profile icon are saved with your Loom account.</CardDescription>
                </CardHeader>
                <CardContent>
                  {!syncAvailable && (
                    <Alert className="mb-5">
                      <ShieldCheck />
                      <AlertDescription>
                        This sign-in came from an earlier Loom version. Sign out and sign in again to enable profile syncing.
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
                          <InputGroup className="h-7">
                            <InputGroupAddon className="h-7"><UserRound /></InputGroupAddon>
                            <InputGroupInput
                              id="profile-name"
                              className="h-7 text-sm"
                              value={displayName}
                              onChange={(event) => setDisplayName(event.target.value)}
                              placeholder="What should Loom call you?"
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
                      <div className="grid grid-cols-4 gap-2">
                        {USER_AVATAR_STYLES.map((option, index) => {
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
                              aria-label={"Choose profile shape " + (index + 1)}
                              aria-pressed={selected}
                              className={`relative flex flex-col items-center gap-1.5 rounded-lg border p-2 transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected ? "border-primary bg-accent/70 shadow-sm" : "border-border/70"}`}
                            >
                              <AgentAvatar
                                name={"Profile shape " + (index + 1)}
                                color={avatarColor}
                                avatarStyle={option.id}
                                size={48}
                                animated={false}
                                className="drop-shadow-sm"
                              />
                              {selected && <span className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full border border-background bg-primary text-primary-foreground"><Check className="size-2.5" /></span>}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>

                    <fieldset disabled={!syncAvailable || busy} className="space-y-2 disabled:opacity-60">
                      <legend className="text-sm font-medium">Pick a color</legend>
                      <div className="flex flex-wrap gap-2">
                        {YARN_COLORS.map((option) => {
                          const selected = avatarColor === option.value && !customImage;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              aria-label={`Choose ${option.name}`}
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
                      <p className="text-xs text-muted-foreground">{customImage ? "Your uploaded image" : `${getYarnColorName(avatarColor)} color`}</p>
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
                      <CardDescription>Connect Google to use it with this Loom account.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
                        <div className="flex items-center gap-2 text-sm font-medium"><GoogleMark /> Google</div>
                        <Badge variant={account.linked_providers?.includes("google") ? "secondary" : "outline"}>
                          {account.linked_providers?.includes("google") ? "Connected" : "Not connected"}
                        </Badge>
                      </div>
                      {!account.linked_providers?.includes("google") && (
                        <Button variant="outline" onClick={() => void connectGoogle()} disabled={busy} className="w-full">
                          {googleLinking ? <Loader2 className="animate-spin" /> : <Link2 />}
                          Connect Google
                        </Button>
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
                    <CardDescription>Account details and connected server links sync through Loom.</CardDescription>
                    <CardAction>
                      <Badge variant="outline" className="gap-1.5 whitespace-nowrap">
                        <span className={`size-1.5 rounded-full ${syncAvailable ? "bg-emerald-500" : "bg-muted-foreground"}`} />
                        {syncAvailable ? "Connected to Loom" : "Re-sign in to connect"}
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
          <img
            src="/loom-icon.png"
            alt="Loom logo"
            className="size-8 rounded-lg border border-white/30 bg-white/95 object-cover shadow-sm"
          />
          <span>Loom</span>
        </div>

        <div className="relative flex min-h-[142px] flex-1 items-center justify-center py-3 sm:min-h-[170px] lg:min-h-0">
          <div ref={authArtRef} className="loom-auth-art relative size-[196px] sm:size-[224px] lg:size-[280px]" aria-hidden="true">
            <div className="loom-auth-orbit loom-auth-orbit--wide" />
            <div className="loom-auth-orbit loom-auth-orbit--diagonal-one" />
            <div className="loom-auth-orbit loom-auth-orbit--diagonal-two" />
            <div className="loom-auth-orbit loom-auth-orbit--thread-one" />
            <div className="loom-auth-orbit loom-auth-orbit--thread-two" />
            <div className="loom-auth-nucleus left-1/2 top-1/2 flex size-[76px] items-center justify-center rounded-2xl border border-white/35 bg-white/20 p-2 shadow-[0_18px_48px_rgba(39,11,40,0.3)] backdrop-blur-md sm:size-[88px] sm:p-3">
              <img src="/loom-icon.png" alt="" className="size-full rounded-xl border border-white/45 object-cover shadow-[0_0_28px_rgba(255,255,255,0.32)]" />
            </div>
            {USER_AVATAR_STYLES.map((style, index) => (
              <span
                key={style.id}
                ref={(element) => {
                  authFaceRefs.current[index] = element;
                }}
                className="loom-auth-yarn"
              >
                <AgentAvatar
                  name={"Loom profile face " + (index + 1)}
                  avatarStyle={style.id}
                  color={YARN_COLORS[index * 3].value}
                  size={52}
                  className="rounded-full border-2 border-white/70 bg-background shadow-xl"
                />
              </span>
            ))}
          </div>
        </div>

        <div className="relative shrink-0 space-y-1.5">
          <h2 className="text-2xl font-semibold leading-tight tracking-tight">Your space, tied together.</h2>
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

          <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-muted/60 p-1" role="group" aria-label="Account type">
            {(["login", "signup"] as Mode[]).map((nextMode) => (
              <Button
                key={nextMode}
                type="button"
                aria-pressed={mode === nextMode}
                variant={mode === nextMode ? "secondary" : "ghost"}
                onClick={() => {
                  setMode(nextMode);
                  setError("");
                  setNotice("");
                }}
              >
                {nextMode === "login" ? "Sign in" : "Sign up"}
              </Button>
            ))}
          </div>

          {GOOGLE_AUTH_UI_ENABLED && (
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

          <form onSubmit={(event) => void submit(event)} className="space-y-3">
            <div className={mode === "signup" ? "grid gap-3 sm:grid-cols-2" : "space-y-3"}>
              {mode === "signup" && (
                <div className="space-y-1.5">
                  <Label htmlFor="account-name">Name</Label>
                  <InputGroup>
                    <InputGroupAddon><UserRound /></InputGroupAddon>
                    <InputGroupInput
                      id="account-name"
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
                <InputGroup>
                  <InputGroupAddon><Mail /></InputGroupAddon>
                  <InputGroupInput
                    id="account-email"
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
                <InputGroup>
                  <InputGroupAddon><Lock /></InputGroupAddon>
                  <InputGroupInput
                    id="account-password"
                    type={passwordVisible ? "text" : "password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    disabled={busy}
                  />
                  <InputGroupAddon align="inline-end">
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
                  <InputGroup>
                    <InputGroupAddon><Check /></InputGroupAddon>
                    <InputGroupInput
                      id="account-confirm"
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

            <Button type="submit" disabled={busy} className="w-full">
              {busy && <Loader2 className="animate-spin" />}
              {mode === "login" ? "Sign in with email" : "Create account"}
            </Button>
          </form>
        </div>
      </section>
    </div>
  );
}
