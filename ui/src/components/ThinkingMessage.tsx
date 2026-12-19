import { useState } from "react";

const MESSAGES = {
  think: [
    "Untangling the thought pile…",
    "Asking the neurons to use indoor voices…",
    "Consulting the tiny committee…",
    "Giving this question a quick spin…",
    "Shuffling ideas into a tidy little ball…",
    "Checking whether the answer needs a hat…",
    "Warming up the answer machine…",
    "Looking for the loose end…",
  ],
  review: [
    "Passing the tiny clipboard around…",
    "Comparing notes before anyone gets dramatic…",
    "Checking that every Agent brought an idea…",
  ],
  merge: [
    "Tying the best bits together…",
    "Removing duplicate thoughts, one knot at a time…",
    "Turning the idea pile into one answer…",
  ],
} as const;

export default function ThinkingMessage({
  kind = "think",
}: {
  kind?: keyof typeof MESSAGES;
}) {
  const [message] = useState(() => {
    const options = MESSAGES[kind];
    return options[Math.floor(Math.random() * options.length)];
  });

  return (
    <span role="status" aria-live="polite">
      {message}
    </span>
  );
}
