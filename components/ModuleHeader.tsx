import type { ReactNode } from "react";

/** Drawn scenes in public/art, one per kind of work. */
export type HeaderArt =
  | "ship"
  | "crane"
  | "truck"
  | "docs"
  | "tdocs"
  | "house"
  | "money"
  | "id";

type ModuleHeaderProps = {
  title: string;
  description?: string;
  action?: ReactNode;
  art?: HeaderArt;
};

/** Light-blue page banner: title and buttons on the left, artwork on the right. */
export default function ModuleHeader({
  title,
  description,
  action,
  art = "ship",
}: ModuleHeaderProps) {
  return (
    <header className="relative mb-5 flex min-h-[116px] items-center overflow-hidden rounded-2xl bg-banner">
      <div className="relative z-[1] min-w-0 flex-1 px-5 py-4 md:max-w-[58%] md:px-6">
        <h1 className="text-[22px] font-bold leading-tight tracking-tight text-zinc-900">
          {title}
        </h1>
        {description && (
          <p className="mt-1 text-xs text-zinc-600">{description}</p>
        )}
        {action ? <div className="mt-3 flex flex-wrap gap-2">{action}</div> : null}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/art/${art}.svg`}
        alt=""
        width={420}
        height={132}
        className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-[40%] max-w-[460px] object-cover object-bottom [mask-image:linear-gradient(to_right,transparent,#000_18%)] md:block"
      />
    </header>
  );
}
