import { createElement, forwardRef } from "react";
import type { IconComponent, IconProps } from "reicon-react/createIcon";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Download,
  Folder,
  FolderOpen,
  Grid2,
  List,
  Maximize2,
  Minimize,
  Minus,
  Notebook,
  Plus,
  Refresh,
  Scan,
  Search,
  SidebarLeft,
  Upload,
  X,
} from "reicon-react";
import { cn } from "./cn";

/**
 * Reicon glyph standardized per DESIGN.md:
 * 18px icon body, 1.5px stroke width, centered inside a 24px x 24px transparent frame.
 */
function framedIcon(Icon: IconComponent) {
  const Framed = forwardRef<SVGSVGElement, IconProps>(({ className, style, ...props }, ref) =>
    createElement(
      "span",
      {
        className: cn("inline-flex shrink-0 items-center justify-center", className),
        style: { ...style, width: 24, height: 24 },
      },
      createElement(Icon, {
        ...props,
        ref,
        size: 18,
        strokeWidth: 1.5,
        style: { width: 18, height: 18 },
      }),
    ),
  );
  Framed.displayName = `Framed${Icon.displayName || "Icon"}`;
  return Framed;
}

export const ArrowLeftIcon = framedIcon(ArrowLeft);
export const ArrowRightIcon = framedIcon(ArrowRight);
export const BookOpenIcon = framedIcon(BookOpen);
export const CheckIcon = framedIcon(Check);
export const ChevronDownIcon = framedIcon(ChevronDown);
export const ChevronLeftIcon = framedIcon(ChevronLeft);
export const ChevronRightIcon = framedIcon(ChevronRight);
export const ChevronUpIcon = framedIcon(ChevronUp);
export const DownloadIcon = framedIcon(Download);
export const ExpandIcon = framedIcon(Maximize2);
export const MinimizeIcon = framedIcon(Minimize);
export const FocusIcon = framedIcon(Scan);
export const FolderIcon = framedIcon(Folder);
export const FolderOpenIcon = framedIcon(FolderOpen);
export const GridIcon = framedIcon(Grid2);
export const ListIcon = framedIcon(List);
export const MinusIcon = framedIcon(Minus);
export const NotebookIcon = framedIcon(Notebook);
export const PlusIcon = framedIcon(Plus);
export const RefreshIcon = framedIcon(Refresh);
export const SearchIcon = framedIcon(Search);
export const SidebarLeftIcon = framedIcon(SidebarLeft);
export const UploadIcon = framedIcon(Upload);
export const CloseIcon = framedIcon(X);
