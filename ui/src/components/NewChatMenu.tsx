import { MessageSquare, Plus, Users } from "@/components/ui/icons";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

export default function NewChatMenu({
  collapsed = false,
  onNewChat,
  onNewTeamChat,
  onCreateYarn,
}: {
  collapsed?: boolean;
  onNewChat: () => void;
  onNewTeamChat: () => void;
  onCreateYarn: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon"
            className={collapsed ? "mx-auto flex" : undefined}
            title="Start a chat"
            aria-label="Start a chat"
          />
        }
      >
        <Plus />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuItem onClick={onNewChat}>
          <MessageSquare />
          New one-to-one chat
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onNewTeamChat}>
          <Users />
          New team chat
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onCreateYarn}>
          <Plus />
          Create an Agent
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
