import type { ComponentType, ReactNode, SVGProps } from "react";

export type IconProps = { size?: number; className?: string } & Omit<SVGProps<SVGSVGElement>, "width" | "height" | "viewBox" | "children">;
type IconComponent = ComponentType<IconProps>;

function make(children: ReactNode, fill = "none"): IconComponent {
  function Glyph({ size = 20, className, ...rest }: IconProps) {
    return (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill={fill}
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className={className}
        {...rest}
      >
        {children}
      </svg>
    );
  }
  return Glyph;
}

const heartPath = "M12 20s-7.5-4.6-9-9.3C2 7.5 4 5 6.8 5c1.9 0 3.5 1 5.2 3 1.7-2 3.3-3 5.2-3C20 5 22 7.5 21 10.7 19.5 15.4 12 20 12 20z";

export const HomeIcon = make(<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />);
export const ChatsIcon = make(<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" />);
export const BagIcon = make(<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2" />);
export const TasksIcon = make(<path d="M9 6h11M9 12h11M9 18h11M3.5 6l1.5 1.5L7 5M3.5 12l1.5 1.5L7 11M3.5 18l1.5 1.5L7 17" />);
export const CrownIcon = make(<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" />);
export const UserIcon = make(<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c0-3.3 3.6-6 8-6s8 2.7 8 6" />);
export const SearchIcon = make(<path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" />);
export const SlidersIcon = make(<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4" />);
export const HeartIcon = make(<path d={heartPath} />);
export const HeartFillIcon = make(<path d={heartPath} />, "currentColor");
export const CloseIcon = make(<path d="M6 6l12 12M18 6 6 18" />);
export const BackIcon = make(<path d="M15 5l-7 7 7 7" />);
export const ChevronRightIcon = make(<path d="M9 5l7 7-7 7" />);
export const ChevronDownIcon = make(<path d="M5 9l7 7 7-7" />);
export const SendIcon = make(<path d="M12 19V5M5 12l7-7 7 7" />);
export const LockIcon = make(<path d="M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3" />);
export const CheckIcon = make(<path d="M5 12.5l4.5 4.5L19 7.5" />);
export const GiftIcon = make(<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C9.5 7 8 6 8 4.5S10 2.5 12 7zM12 7c2.5 0 4-1 4-2.5S14 2.5 12 7z" />);
export const CoinIcon = make(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M14.6 9.6c-.5-.8-1.5-1.3-2.6-1.3-1.4 0-2.5.8-2.5 1.9 0 2.6 5.2 1.3 5.2 3.9 0 1.1-1.1 1.9-2.7 1.9-1.2 0-2.2-.5-2.7-1.3M12 6.5v1.8M12 15.8v1.7" />
  </>,
);
export const StarIcon = make(<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" />);
export const SparkleIcon = make(<path d="M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />);
export const ImageIcon = make(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 16l5-5 4 4 3-3 6 6M8.5 9h.01" />
  </>,
);
export const MicIcon = make(<path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3zM6 11a6 6 0 0 0 12 0M12 17v4" />);
export const SunIcon = make(
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4" />
  </>,
);
export const MoonIcon = make(<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />);
export const PlusIcon = make(<path d="M12 5v14M5 12h14" />);
export const SettingsIcon = make(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
  </>,
);
export const BoltIcon = make(<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />);
export const SmileIcon = make(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 14c.8 1.2 2 1.8 3.5 1.8s2.7-.6 3.5-1.8M9 9.5h.01M15 9.5h.01" />
  </>,
);
export const VideoIcon = make(
  <>
    <rect x="3" y="6" width="13" height="12" rx="2" />
    <path d="M16 10.5l5-3v9l-5-3" />
  </>,
);
export const MessageIcon = make(<path d="M4 5h16v11H9l-5 4z" />);
export const ShirtIcon = make(<path d="M8 3 3 6l2 4 3-1v12h8V9l3 1 2-4-5-3a4 4 0 0 1-8 0z" />);
export const WandIcon = make(<path d="M5 19 16 8M14 6l4 4M18 3v3M16.5 4.5h3M6 5v2M5 6h2" />);
export const GemIcon = make(<path d="M6 4h12l3 5-9 11L3 9zM3 9h18M9 4 8 9l4 11M15 4l1 5-4 11" />);
export const BoxIcon = make(<path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8" />);
export const LayersIcon = make(<path d="M12 3 3 8l9 5 9-5zM3 12.5l9 5 9-5M3 16.5l9 5 9-5" />);
export const PaletteIcon = make(
  <>
    <path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2-.5-1 0-2 1.2-2H17a4 4 0 0 0 4-4c0-5-4-10-9-10z" />
    <path d="M7.5 11h.01M10 7.5h.01M14.5 7.5h.01" />
  </>,
);
export const LinkIcon = make(<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />);
export const LifebuoyIcon = make(
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="3.5" />
    <path d="M5.6 5.6l3.9 3.9M14.5 14.5l3.9 3.9M18.4 5.6l-3.9 3.9M9.5 14.5l-3.9 3.9" />
  </>,
);
export const UsersIcon = make(<path d="M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3 2.9-5 6.5-5s6.5 2 6.5 5M16 4.3a3.5 3.5 0 0 1 0 6.4M18 15c2 .6 3.5 2 3.5 5" />);
export const InfinityIcon = make(<path d="M7 8c-2.2 0-4 1.8-4 4s1.8 4 4 4c4 0 6-8 10-8 2.2 0 4 1.8 4 4s-1.8 4-4 4c-4 0-6-8-10-8z" />);
export const EyeIcon = make(<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />);
export const FilmIcon = make(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
  </>,
);
export const LeafIcon = make(<path d="M5 19c0-9 5-14 15-14 0 10-5 15-14 15zM5 19l8-8" />);
export const FlameIcon = make(<path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.5 1 2 2 2 0-3-.5-5 1-8z" />);
export const BellIcon = make(<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15zM10 21h4" />);
export const CopyIcon = make(
  <>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </>,
);
export const ReplyIcon = make(<path d="M10 5 4 11l6 6M4 11h9a7 7 0 0 1 7 7v1" />);
export const PinIcon = make(<path d="M9 4h6l-1 6 3 3v1.5H7V13l3-3zM12 14.5V21" />);
export const PencilIcon = make(<path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19zM14.5 6.5l3 3" />);
export const TrashIcon = make(<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />);
export const UndoIcon = make(<path d="M9 14 4 9l5-5M4 9h9a7 7 0 0 1 0 14h-2" />);
export const RefreshIcon = make(<path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4" />);
export const PaperclipIcon = make(<path d="M20 11.5 12 19.5a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L10 17a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6" />);

export const Icon = {
  home: HomeIcon,
  chats: ChatsIcon,
  bag: BagIcon,
  tasks: TasksIcon,
  crown: CrownIcon,
  user: UserIcon,
  search: SearchIcon,
  sliders: SlidersIcon,
  heart: HeartIcon,
  heartFill: HeartFillIcon,
  close: CloseIcon,
  back: BackIcon,
  chevronRight: ChevronRightIcon,
  chevronDown: ChevronDownIcon,
  send: SendIcon,
  lock: LockIcon,
  check: CheckIcon,
  gift: GiftIcon,
  coin: CoinIcon,
  star: StarIcon,
  sparkle: SparkleIcon,
  image: ImageIcon,
  mic: MicIcon,
  sun: SunIcon,
  moon: MoonIcon,
  plus: PlusIcon,
  settings: SettingsIcon,
  bolt: BoltIcon,
  smile: SmileIcon,
  video: VideoIcon,
  message: MessageIcon,
  shirt: ShirtIcon,
  wand: WandIcon,
  gem: GemIcon,
  box: BoxIcon,
  layers: LayersIcon,
  palette: PaletteIcon,
  link: LinkIcon,
  lifebuoy: LifebuoyIcon,
  users: UsersIcon,
  infinity: InfinityIcon,
  eye: EyeIcon,
  film: FilmIcon,
  leaf: LeafIcon,
  flame: FlameIcon,
  copy: CopyIcon,
  bell: BellIcon,
  reply: ReplyIcon,
  pin: PinIcon,
  pencil: PencilIcon,
  trash: TrashIcon,
  undo: UndoIcon,
  refresh: RefreshIcon,
  paperclip: PaperclipIcon,
} as const satisfies Record<string, IconComponent>;

export type IconId = keyof typeof Icon;

export function AppIcon({ id, size, className }: { id: IconId } & IconProps) {
  const Glyph = Icon[id];
  return <Glyph size={size} className={className} />;
}
