import { cn, initialFromEmail } from "@/lib/format";

type UserAvatarProps = {
  email?: string | null;
  className?: string;
};

/** Avatar tipográfico con la inicial del correo. No depende de imágenes externas. */
export function UserAvatar({ email, className }: UserAvatarProps) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "avatar-surface inline-flex size-9 shrink-0 select-none items-center justify-center rounded-full",
        "border border-mint/20",
        "text-[12px] font-extrabold tracking-[-0.02em] text-mint",
        className,
      )}
    >
      {initialFromEmail(email)}
    </span>
  );
}
