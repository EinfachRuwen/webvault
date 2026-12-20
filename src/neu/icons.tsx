// Symbole im Stil von SF Symbols: eigenes 24er-Raster, einheitliche Strichstärke 1,7, runde Enden.
// Gefüllte Varianten (…Fill) für ausgewählte Tabs und Zustände – wie in iOS. Keine Icon-Fonts, keine externen Dateien.
import type { ReactNode, SVGProps } from 'react';

function Icon({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
      {children}
    </svg>
  );
}
function Solid({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" stroke="none" aria-hidden="true" focusable="false" {...props}>
      {children}
    </svg>
  );
}
type P = SVGProps<SVGSVGElement>;

// ---------------------------------------------------------------- Sicherheit
export const LockIcon = (p: P) => <Icon {...p}><rect x="5" y="10.5" width="14" height="10" rx="2.6" /><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.6 0v2.7" /></Icon>;
export const LockFillIcon = (p: P) => <Solid {...p}><path d="M7.4 10.2V7.8a4.6 4.6 0 0 1 9.2 0v2.4h.2A2.6 2.6 0 0 1 19.4 12.8v5.4a2.6 2.6 0 0 1-2.6 2.6H7.2a2.6 2.6 0 0 1-2.6-2.6v-5.4a2.6 2.6 0 0 1 2.6-2.6zm1.7 0h5.8V7.8a2.9 2.9 0 0 0-5.8 0z" /></Solid>;
export const UnlockIcon = (p: P) => <Icon {...p}><rect x="5" y="10.5" width="14" height="10" rx="2.6" /><path d="M8.2 10.5V7.8a3.8 3.8 0 0 1 7.3-1.5" /></Icon>;
export const ShieldIcon = (p: P) => <Icon {...p}><path d="M12 3.2 5.2 5.8v5.4c0 4.3 2.9 7.8 6.8 9.6 3.9-1.8 6.8-5.3 6.8-9.6V5.8z" /><path d="m9 12 2.1 2.1L15.2 10" /></Icon>;
export const KeyIcon = (p: P) => <Icon {...p}><circle cx="8" cy="12" r="3.6" /><path d="M11.6 12H20.5M17.5 12v3M20.5 12v2.2" /></Icon>;
export const FaceIdIcon = (p: P) => <Icon {...p}><path d="M4 8V6.5A2.5 2.5 0 0 1 6.5 4H8M16 4h1.5A2.5 2.5 0 0 1 20 6.5V8M20 16v1.5a2.5 2.5 0 0 1-2.5 2.5H16M8 20H6.5A2.5 2.5 0 0 1 4 17.5V16" /><path d="M9 9.2v1.3M15 9.2v1.3M12 9.5v3.3h-.9M9.4 15.2a3.8 3.8 0 0 0 5.2 0" /></Icon>;

// ---------------------------------------------------------------- Ablage
export const FolderIcon = (p: P) => <Icon {...p}><path d="M3.5 7.4A2.4 2.4 0 0 1 5.9 5h3.5a2 2 0 0 1 1.5.7l1 1.1a2 2 0 0 0 1.5.7h4.7a2.4 2.4 0 0 1 2.4 2.4v7.7a2.4 2.4 0 0 1-2.4 2.4H5.9a2.4 2.4 0 0 1-2.4-2.4z" /><path d="M3.5 10h17" /></Icon>;
export const FolderFillIcon = (p: P) => <Solid {...p}><path d="M5.9 4.2h3.5c.8 0 1.6.3 2.1 1l.9 1c.3.4.7.5 1.1.5h4.7a3.2 3.2 0 0 1 3.2 3.2v.3H2.7V7.4a3.2 3.2 0 0 1 3.2-3.2zM2.7 11.4h18.6v5.9a3.2 3.2 0 0 1-3.2 3.2H5.9a3.2 3.2 0 0 1-3.2-3.2z" /></Solid>;
export const FolderPlusIcon = (p: P) => <Icon {...p}><path d="M3.5 7.4A2.4 2.4 0 0 1 5.9 5h3.5a2 2 0 0 1 1.5.7l1 1.1a2 2 0 0 0 1.5.7h4.7a2.4 2.4 0 0 1 2.4 2.4v7.7a2.4 2.4 0 0 1-2.4 2.4H5.9a2.4 2.4 0 0 1-2.4-2.4z" /><path d="M12 11v5.4M9.3 13.7h5.4" /></Icon>;
export const FileIcon = (p: P) => <Icon {...p}><path d="M13.6 3.5H7.4a2.4 2.4 0 0 0-2.4 2.4v12.2a2.4 2.4 0 0 0 2.4 2.4h9.2a2.4 2.4 0 0 0 2.4-2.4V8.9z" /><path d="M13.6 3.5v3.6a1.8 1.8 0 0 0 1.8 1.8H19" /></Icon>;
export const DocIcon = (p: P) => <Icon {...p}><path d="M13.6 3.5H7.4a2.4 2.4 0 0 0-2.4 2.4v12.2a2.4 2.4 0 0 0 2.4 2.4h9.2a2.4 2.4 0 0 0 2.4-2.4V8.9z" /><path d="M13.6 3.5v3.6a1.8 1.8 0 0 0 1.8 1.8H19M8.8 13h6.4M8.8 16.4h4.4" /></Icon>;
export const TextIcon = DocIcon;
export const ZipIcon = (p: P) => <Icon {...p}><path d="M13.6 3.5H7.4a2.4 2.4 0 0 0-2.4 2.4v12.2a2.4 2.4 0 0 0 2.4 2.4h9.2a2.4 2.4 0 0 0 2.4-2.4V8.9z" /><path d="M11 3.8v1.6M11 7.2v1.6M11 10.6v1.6M9.6 14h2.8v3.2H9.6z" /></Icon>;
export const ImageIcon = (p: P) => <Icon {...p}><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="9.6" r="1.6" /><path d="m20.5 15.5-4.4-4.2a1.5 1.5 0 0 0-2.1 0L6.5 19.5" /></Icon>;
export const PhotosIcon = (p: P) => <Icon {...p}><rect x="6.5" y="3.5" width="14" height="13" rx="2.8" /><path d="M17.5 19.5H6.3a2.8 2.8 0 0 1-2.8-2.8V7.5" /><path d="m20.5 13-3.4-3.2a1.4 1.4 0 0 0-2 0L9.8 15" /><circle cx="11" cy="8" r="1.3" /></Icon>;
export const VideoIcon = (p: P) => <Icon {...p}><rect x="3" y="6" width="12.6" height="12" rx="2.8" /><path d="m15.6 10.4 4.1-2.5a.8.8 0 0 1 1.2.7v6.8a.8.8 0 0 1-1.2.7l-4.1-2.5z" /></Icon>;
export const AudioIcon = (p: P) => <Icon {...p}><path d="M9 18.2V6.6l10-2.1v11.4" /><circle cx="6.6" cy="18.2" r="2.4" /><circle cx="16.6" cy="15.9" r="2.4" /></Icon>;
export const CloudIcon = (p: P) => <Icon {...p}><path d="M7.2 18.5h10a3.8 3.8 0 0 0 .5-7.6 5.6 5.6 0 0 0-10.8-.9 4.3 4.3 0 0 0 .3 8.5z" /></Icon>;
export const CloudPlusIcon = (p: P) => <Icon {...p}><path d="M7.2 18.5h10a3.8 3.8 0 0 0 .5-7.6 5.6 5.6 0 0 0-10.8-.9 4.3 4.3 0 0 0 .3 8.5z" /><path d="M12 11.2v4.6M9.7 13.5h4.6" /></Icon>;
export const DriveIcon = (p: P) => <Icon {...p}><rect x="3.5" y="13" width="17" height="6.5" rx="2.2" /><path d="M5.2 13 7.6 6.3A2 2 0 0 1 9.5 5h5a2 2 0 0 1 1.9 1.3l2.4 6.7M16.5 16.3h.01" /></Icon>;
export const LaptopIcon = (p: P) => <Icon {...p}><rect x="5" y="5.5" width="14" height="9.8" rx="1.8" /><path d="M2.8 18.5h18.4" /></Icon>;
export const PhoneIcon = (p: P) => <Icon {...p}><rect x="7" y="3" width="10" height="18" rx="2.6" /><path d="M10.8 5.4h2.4" /></Icon>;
export const AntennaIcon = (p: P) => <Icon {...p}><path d="M12 13.2v7.3M8.6 9.6a4.8 4.8 0 0 1 6.8 0M5.7 6.7a8.9 8.9 0 0 1 12.6 0" /><circle cx="12" cy="12.4" r="1.2" fill="currentColor" stroke="none" /></Icon>;

// ---------------------------------------------------------------- Aktionen
export const UploadIcon = (p: P) => <Icon {...p}><path d="M12 15.5V4.2m0 0L8 8.2m4-4 4 4" /><path d="M4.5 14.5v2.8a2.4 2.4 0 0 0 2.4 2.4h10.2a2.4 2.4 0 0 0 2.4-2.4v-2.8" /></Icon>;
export const DownloadIcon = (p: P) => <Icon {...p}><path d="M12 4.2v11.3m0 0-4-4m4 4 4-4" /><path d="M4.5 14.5v2.8a2.4 2.4 0 0 0 2.4 2.4h10.2a2.4 2.4 0 0 0 2.4-2.4v-2.8" /></Icon>;
export const ShareIcon = (p: P) => <Icon {...p}><path d="M12 14.2V3.6m0 0L8.6 7m3.4-3.4L15.4 7" /><path d="M8.5 10H7.2a2.2 2.2 0 0 0-2.2 2.2v6a2.2 2.2 0 0 0 2.2 2.2h9.6a2.2 2.2 0 0 0 2.2-2.2v-6a2.2 2.2 0 0 0-2.2-2.2h-1.3" /></Icon>;
export const TrashIcon = (p: P) => <Icon {...p}><path d="M4.5 6.8h15M9.6 6.8V5.2a1.3 1.3 0 0 1 1.3-1.3h2.2a1.3 1.3 0 0 1 1.3 1.3v1.6M6.4 6.8l.8 11.5a2 2 0 0 0 2 1.8h5.6a2 2 0 0 0 2-1.8l.8-11.5M10.2 10.6v5.6M13.8 10.6v5.6" /></Icon>;
export const PencilIcon = (p: P) => <Icon {...p}><path d="M14.8 5.6 18.4 9.2M4.8 19.2l.7-3.6L15.7 5.4a2 2 0 0 1 2.9 0l.1.1a2 2 0 0 1 0 2.9L8.4 18.6z" /></Icon>;
export const CopyIcon = (p: P) => <Icon {...p}><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.4" /><path d="M15.5 8.5V6.4A2.4 2.4 0 0 0 13.1 4H6.4A2.4 2.4 0 0 0 4 6.4v6.7a2.4 2.4 0 0 0 2.4 2.4h2.1" /></Icon>;
export const DuplicateIcon = (p: P) => <Icon {...p}><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.4" /><path d="M15.5 8.5V6.4A2.4 2.4 0 0 0 13.1 4H6.4A2.4 2.4 0 0 0 4 6.4v6.7a2.4 2.4 0 0 0 2.4 2.4h2.1M14.2 11.8v5M11.7 14.3h5" /></Icon>;
export const PasteIcon = (p: P) => <Icon {...p}><path d="M9 4.5h6v3H9z" /><path d="M15 5.5h1.6a2.4 2.4 0 0 1 2.4 2.4v10.2a2.4 2.4 0 0 1-2.4 2.4H7.4A2.4 2.4 0 0 1 5 18.1V7.9a2.4 2.4 0 0 1 2.4-2.4H9" /></Icon>;
export const MoveIcon = (p: P) => <Icon {...p}><path d="M3.5 7.4A2.4 2.4 0 0 1 5.9 5h3.5a2 2 0 0 1 1.5.7l1 1.1a2 2 0 0 0 1.5.7h4.7a2.4 2.4 0 0 1 2.4 2.4v2" /><path d="M3.5 9.5v7.8a2.4 2.4 0 0 0 2.4 2.4h5.6M14.5 17h6.5m0 0-2.6-2.6M21 17l-2.6 2.6" /></Icon>;
export const PlusIcon = (p: P) => <Icon {...p}><path d="M12 5v14M5 12h14" /></Icon>;
export const MinusIcon = (p: P) => <Icon {...p}><path d="M5 12h14" /></Icon>;
export const CheckIcon = (p: P) => <Icon {...p}><path d="m5.2 12.6 4.3 4.3L18.8 7.4" /></Icon>;
export const CloseIcon = (p: P) => <Icon {...p}><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></Icon>;
export const UndoIcon = (p: P) => <Icon {...p}><path d="M8.8 14.2 4.5 9.9l4.3-4.3M4.5 9.9h9.7a5.3 5.3 0 0 1 0 10.6h-2.7" /></Icon>;
export const RefreshIcon = (p: P) => <Icon {...p}><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" /></Icon>;
export const SelectIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="8.5" /><path d="m8.3 12.3 2.5 2.5 5-5.2" /></Icon>;
export const CheckCircleFillIcon = (p: P) => <Solid {...p}><path d="M12 2.8a9.2 9.2 0 1 1 0 18.4 9.2 9.2 0 0 1 0-18.4zm4.2 6a.9.9 0 0 0-1.3 0l-4 4.2-1.8-1.8a.9.9 0 1 0-1.3 1.3l2.5 2.5c.4.4.9.4 1.3 0l4.6-4.9a.9.9 0 0 0 0-1.3z" /></Solid>;
export const EllipsisIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="8.5" /><circle cx="8" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="16" cy="12" r="1" fill="currentColor" stroke="none" /></Icon>;
export const MoreIcon = (p: P) => <Solid {...p}><circle cx="6" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="18" cy="12" r="1.8" /></Solid>;

// ---------------------------------------------------------------- Navigation
export const ChevronIcon = (p: P) => <Icon {...p}><path d="m9.5 5.5 6.5 6.5-6.5 6.5" /></Icon>;
export const ArrowLeftIcon = (p: P) => <Icon {...p}><path d="M14.5 5.5 8 12l6.5 6.5" /></Icon>;
export const BackIcon = (p: P) => <Icon {...p} strokeWidth={2.4}><path d="M14.8 4.8 7.6 12l7.2 7.2" /></Icon>;
export const ChevronDownIcon = (p: P) => <Icon {...p}><path d="m6 9.5 6 6 6-6" /></Icon>;
export const ChevronUpDownIcon = (p: P) => <Icon {...p}><path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4" /></Icon>;
export const SidebarIcon = (p: P) => <Icon {...p}><rect x="3" y="4.8" width="18" height="14.4" rx="3" /><path d="M9.3 4.8v14.4M5.6 8.6h1.3M5.6 11.4h1.3M5.6 14.2h1.3" /></Icon>;
export const HomeIcon = (p: P) => <Icon {...p}><path d="M4.5 10.6 12 4.4l7.5 6.2v7.6a2 2 0 0 1-2 2h-3.2v-5.6H9.7v5.6H6.5a2 2 0 0 1-2-2z" /></Icon>;
export const SearchIcon = (p: P) => <Icon {...p}><circle cx="10.8" cy="10.8" r="6.3" /><path d="m15.4 15.4 4.6 4.6" /></Icon>;
export const XCircleIcon = (p: P) => <Solid {...p}><path d="M12 2.8a9.2 9.2 0 1 1 0 18.4 9.2 9.2 0 0 1 0-18.4zM9.4 8.2a.85.85 0 0 0-1.2 1.2L10.8 12l-2.6 2.6a.85.85 0 1 0 1.2 1.2l2.6-2.6 2.6 2.6a.85.85 0 0 0 1.2-1.2L13.2 12l2.6-2.6a.85.85 0 0 0-1.2-1.2L12 10.8z" /></Solid>;

// ---------------------------------------------------------------- Darstellung
export const GridIcon = (p: P) => <Icon {...p}><rect x="4" y="4" width="6.6" height="6.6" rx="1.8" /><rect x="13.4" y="4" width="6.6" height="6.6" rx="1.8" /><rect x="4" y="13.4" width="6.6" height="6.6" rx="1.8" /><rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.8" /></Icon>;
export const ListIcon = (p: P) => <Icon {...p}><path d="M9.2 6.5h11M9.2 12h11M9.2 17.5h11" /><circle cx="4.8" cy="6.5" r="1.1" fill="currentColor" stroke="none" /><circle cx="4.8" cy="12" r="1.1" fill="currentColor" stroke="none" /><circle cx="4.8" cy="17.5" r="1.1" fill="currentColor" stroke="none" /></Icon>;
export const ColumnsIcon = (p: P) => <Icon {...p}><rect x="3" y="5" width="18" height="14" rx="2.6" /><path d="M9 5v14M15 5v14" /></Icon>;
export const GalleryIcon = (p: P) => <Icon {...p}><rect x="3" y="4" width="18" height="11.5" rx="2.6" /><path d="M4 19.5h3M10.5 19.5h3M17 19.5h3" /></Icon>;
export const SortIcon = (p: P) => <Icon {...p}><path d="M4.5 7h15M7 12h10M9.8 17h4.4" /></Icon>;
export const FilterIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="8.5" /><path d="M7.8 9.6h8.4M9.4 12.4h5.2M10.9 15.2h2.2" /></Icon>;
export const SliderIcon = (p: P) => <Icon {...p}><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></Icon>;
export const ExpandIcon = (p: P) => <Icon {...p}><path d="M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5 13.8 10.2M4.5 19.5l5.7-5.7" /></Icon>;
export const ShrinkIcon = (p: P) => <Icon {...p}><path d="M19 9.5h-4.5V5M5 14.5h4.5V19M14.5 9.5 20 4M9.5 14.5 4 20" /></Icon>;
export const PipIcon = (p: P) => <Icon {...p}><rect x="3" y="5" width="18" height="14" rx="2.6" /><rect x="12" y="11.5" width="6.5" height="5" rx="1.3" fill="currentColor" stroke="none" /></Icon>;
export const EyeIcon = (p: P) => <Icon {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3.1" /></Icon>;
export const EyeOffIcon = (p: P) => <Icon {...p}><path d="M4 4l16 16M10.2 5.7A9.4 9.4 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16.6 16.6 0 0 1-3.1 3.9M6.6 6.9A16.4 16.4 0 0 0 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4-.9M9.9 9.9a3.1 3.1 0 0 0 4.3 4.3" /></Icon>;
export const InfoIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="8.8" /><path d="M12 11v5.3M12 7.8h.01" strokeWidth={2} /></Icon>;
export const QuestionIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="8.8" /><path d="M9.6 9.6a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1.1.9-1.1 1.6v.4M12 16.8h.01" /></Icon>;
export const GearIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4 6 18M18 18l-1.6-1.6M7.6 7.6 6 6" /><circle cx="12" cy="12" r="6.3" /></Icon>;
export const KeyboardIcon = (p: P) => <Icon {...p}><rect x="2.8" y="6" width="18.4" height="12" rx="2.6" /><path d="M6.5 9.6h.01M9.5 9.6h.01M12.5 9.6h.01M15.5 9.6h.01M17.6 9.6h.01M6.5 12.4h.01M9.5 12.4h.01M12.5 12.4h.01M15.5 12.4h.01M8.2 15.2h7.6" strokeWidth={2} /></Icon>;
export const CommandIcon = (p: P) => <Icon {...p}><path d="M9 9V6.8A2.3 2.3 0 1 0 6.8 9H17.2A2.3 2.3 0 1 0 15 6.8V17.2a2.3 2.3 0 1 0 2.2-2.2H6.8A2.3 2.3 0 1 0 9 17.2z" /></Icon>;

// ---------------------------------------------------------------- Medien
export const PlayIcon = (p: P) => <Solid {...p}><path d="M8 5.3v13.4c0 .9 1 1.5 1.8 1l10.3-6.7c.7-.4.7-1.5 0-2L9.8 4.3C9 3.8 8 4.4 8 5.3z" /></Solid>;
export const PauseIcon = (p: P) => <Solid {...p}><rect x="6.5" y="4.5" width="4" height="15" rx="1.4" /><rect x="13.5" y="4.5" width="4" height="15" rx="1.4" /></Solid>;
export const PlayCircleIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="8.8" /><path d="M10.2 8.6v6.8l5.3-3.4z" fill="currentColor" /></Icon>;
export const BackwardIcon = (p: P) => <Icon {...p}><path d="M5.4 12a6.6 6.6 0 1 0 2-4.7M7.2 3.8v3.7h3.7" /><text x="12" y="15.3" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor" stroke="none" fontFamily="-apple-system, system-ui, sans-serif">10</text></Icon>;
export const ForwardIcon = (p: P) => <Icon {...p}><path d="M18.6 12a6.6 6.6 0 1 1-2-4.7M16.8 3.8v3.7h-3.7" /><text x="12" y="15.3" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor" stroke="none" fontFamily="-apple-system, system-ui, sans-serif">10</text></Icon>;
export const VolumeIcon = (p: P) => <Icon {...p}><path d="M4.5 9.4h3.2L12 5.6v12.8l-4.3-3.8H4.5z" fill="currentColor" /><path d="M15.4 9a4.2 4.2 0 0 1 0 6M17.9 6.6a7.6 7.6 0 0 1 0 10.8" /></Icon>;
export const MuteIcon = (p: P) => <Icon {...p}><path d="M4.5 9.4h3.2L12 5.6v12.8l-4.3-3.8H4.5z" fill="currentColor" /><path d="m15.6 9.6 4.8 4.8M20.4 9.6l-4.8 4.8" /></Icon>;
export const LiveIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="5.3" /><circle cx="12" cy="12" r="8.6" strokeDasharray="1.2 2.4" /></Icon>;
export const SlideshowIcon = (p: P) => <Icon {...p}><rect x="3.5" y="5" width="17" height="12.5" rx="2.6" /><path d="M10.4 8.6v5.3l4.4-2.65z" fill="currentColor" /><path d="M8 20.5h8" /></Icon>;

// ---------------------------------------------------------------- Markieren
export const HeartIcon = (p: P) => <Icon {...p}><path d="M12 19.6s-7.6-4.5-8.6-9.6A4.6 4.6 0 0 1 12 6.8a4.6 4.6 0 0 1 8.6 3.2c-1 5.1-8.6 9.6-8.6 9.6z" /></Icon>;
export const HeartFillIcon = (p: P) => <Solid {...p}><path d="M12 20.5a.9.9 0 0 1-.5-.1C11.2 20.2 3.4 15.6 2.5 10.2a5.5 5.5 0 0 1 9.5-4.5 5.5 5.5 0 0 1 9.5 4.5c-.9 5.4-8.7 10-9 10.2a.9.9 0 0 1-.5.1z" /></Solid>;
export const StarIcon = (p: P) => <Icon {...p}><path d="m12 3.9 2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.3l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z" /></Icon>;
export const StarFillIcon = (p: P) => <Solid {...p}><path d="M12 3a.9.9 0 0 1 .8.5l2.3 4.6 5 .7a.9.9 0 0 1 .5 1.6l-3.7 3.6.9 5a.9.9 0 0 1-1.3 1L12 17.6 7.5 20a.9.9 0 0 1-1.3-1l.9-5-3.7-3.6a.9.9 0 0 1 .5-1.6l5-.7 2.3-4.6A.9.9 0 0 1 12 3z" /></Solid>;
export const TagIcon = (p: P) => <Icon {...p}><path d="M3.8 11.3V5.6a1.8 1.8 0 0 1 1.8-1.8h5.7a1.8 1.8 0 0 1 1.3.5l7.6 7.6a1.8 1.8 0 0 1 0 2.6l-5.7 5.7a1.8 1.8 0 0 1-2.6 0l-7.6-7.6a1.8 1.8 0 0 1-.5-1.3z" /><circle cx="8.3" cy="8.3" r="1.3" /></Icon>;
export const ClockIcon = (p: P) => <Icon {...p}><circle cx="12" cy="12" r="8.6" /><path d="M12 7.2V12l3.2 2" /></Icon>;
export const ClockFillIcon = (p: P) => <Solid {...p}><path d="M12 2.8a9.2 9.2 0 1 1 0 18.4 9.2 9.2 0 0 1 0-18.4zm0 3.6a.9.9 0 0 0-.9.9V12c0 .3.2.6.4.8l3.2 2a.9.9 0 1 0 1-1.5L12.9 11.5V7.3a.9.9 0 0 0-.9-.9z" /></Solid>;
export const SparkleIcon = (p: P) => <Icon {...p}><path d="M11 3.5c.6 4.2 2.3 6 6.5 6.5-4.2.6-5.9 2.3-6.5 6.5-.6-4.2-2.3-5.9-6.5-6.5 4.2-.5 5.9-2.3 6.5-6.5z" /><path d="M18 14.5c.3 2 1.1 2.8 3 3-1.9.3-2.7 1.1-3 3-.3-1.9-1.1-2.7-3-3 1.9-.2 2.7-1 3-3z" /></Icon>;
export const SparkleFillIcon = (p: P) => <Solid {...p}><path d="M11 2.6c.2 0 .4.1.4.4.6 4.3 2.2 5.9 6.1 6.5.3 0 .4.2.4.5s-.1.4-.4.4c-3.9.6-5.5 2.2-6.1 6.5 0 .3-.2.4-.4.4s-.4-.1-.4-.4c-.6-4.3-2.2-5.9-6.1-6.5-.3 0-.4-.2-.4-.4s.1-.5.4-.5c3.9-.6 5.5-2.2 6.1-6.5 0-.3.2-.4.4-.4zM18 13.9c.2 0 .3.1.3.3.3 1.8 1 2.5 2.7 2.8.2 0 .3.2.3.3 0 .2-.1.3-.3.3-1.7.3-2.4 1-2.7 2.8 0 .2-.1.3-.3.3s-.3-.1-.3-.3c-.3-1.8-1-2.5-2.7-2.8-.2 0-.3-.1-.3-.3 0-.1.1-.3.3-.3 1.7-.3 2.4-1 2.7-2.8 0-.2.1-.3.3-.3z" /></Solid>;
export const PieIcon = (p: P) => <Icon {...p}><path d="M11 4.6a7.9 7.9 0 1 0 8.4 8.4H11z" /><path d="M14.2 3.6a7.2 7.2 0 0 1 6.2 6.2h-6.2z" /></Icon>;
export const PieFillIcon = (p: P) => <Solid {...p}><path d="M10.2 3.8a.8.8 0 0 1 .8.8v7.6h7.6a.8.8 0 0 1 .8.8 8.6 8.6 0 1 1-9.2-9.2zM14.2 2.8a8 8 0 0 1 7 7 .8.8 0 0 1-.8.9h-6.2a.8.8 0 0 1-.8-.8V3.6a.8.8 0 0 1 .8-.8z" /></Solid>;
export const CalendarIcon = (p: P) => <Icon {...p}><rect x="3.8" y="5" width="16.4" height="15" rx="2.6" /><path d="M3.8 9.6h16.4M8.2 3.4v3M15.8 3.4v3" /></Icon>;
export const DiceIcon = (p: P) => <Icon {...p}><rect x="4" y="4" width="16" height="16" rx="3.6" /><circle cx="8.6" cy="8.6" r="1.1" fill="currentColor" stroke="none" /><circle cx="15.4" cy="15.4" r="1.1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none" /><circle cx="15.4" cy="8.6" r="1.1" fill="currentColor" stroke="none" /><circle cx="8.6" cy="15.4" r="1.1" fill="currentColor" stroke="none" /></Icon>;
export const ArrowDownIcon = (p: P) => <Icon {...p}><path d="M12 4.5v15m0 0-5.5-5.5M12 19.5l5.5-5.5" /></Icon>;
export const ArrowUpIcon = (p: P) => <Icon {...p}><path d="M12 19.5v-15m0 0L6.5 10M12 4.5 17.5 10" /></Icon>;
export const NewBadgeIcon = (p: P) => <Icon {...p}><path d="M12 3.2l2.1 1.6 2.6-.2.9 2.5 2.3 1.3-.6 2.6 1 2.4-2 1.7-.3 2.6-2.6.4-1.6 2.1-2.4-1-2.4 1-1.6-2.1-2.6-.4-.3-2.6-2-1.7 1-2.4-.6-2.6 2.3-1.3.9-2.5 2.6.2z" /><path d="m9.3 12.2 1.9 1.9 3.6-3.8" /></Icon>;
export const ArchiveIcon = (p: P) => <Icon {...p}><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.6" /><path d="M5 9v8.6a2.4 2.4 0 0 0 2.4 2.4h9.2a2.4 2.4 0 0 0 2.4-2.4V9M10 12.8h4" /></Icon>;
export const BoltIcon = (p: P) => <Icon {...p}><path d="M13.2 3.5 5.5 13.4h6l-1 7.1 7.7-9.9h-6z" /></Icon>;
export const WandIcon = (p: P) => <Icon {...p}><path d="m4.5 19.5 10-10M13 5.5V3.8M17.5 10.5h1.7M15.8 7.2l1.2-1.2M15.8 3.8l.01.01M20.2 8.2l.01.01" /><path d="m12.8 8.3 2.9 2.9" /></Icon>;

/** Ordnersymbol wie in der Dateien-App/im Finder: zweifarbig, gefüllt, mit leichtem Glanz. */
export function FolderGlyph({ className, open }: { className?: string; open?: boolean }) {
  // Ordner der Dateien-App: dunklere Rückwand mit Lasche links, hellere Vorderseite mit leichtem Verlauf und Lichtkante
  return (
    <svg viewBox="0 0 64 50" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="fm-folder-front" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--folder-front-hi)' }} />
          <stop offset="1" style={{ stopColor: 'var(--folder-front)' }} />
        </linearGradient>
      </defs>
      <path d="M4 8.5A4.5 4.5 0 0 1 8.5 4h14.2a4.5 4.5 0 0 1 3.4 1.55l3.2 3.7a4.5 4.5 0 0 0 3.4 1.55h22.8a4.5 4.5 0 0 1 4.5 4.5v26.2a4.5 4.5 0 0 1-4.5 4.5h-47A4.5 4.5 0 0 1 4 41.5z" style={{ fill: 'var(--folder-back)' }} />
      <path d={open ? 'M2 19a4 4 0 0 1 4-4h52a4 4 0 0 1 4 4l-2.6 23a5 5 0 0 1-5 4.5H9.6a5 5 0 0 1-5-4.5z' : 'M4 18.5A4.5 4.5 0 0 1 8.5 14h47a4.5 4.5 0 0 1 4.5 4.5v23a4.5 4.5 0 0 1-4.5 4.5h-47A4.5 4.5 0 0 1 4 41.5z'} fill="url(#fm-folder-front)" />
      <path d="M8.5 14h47a4.5 4.5 0 0 1 4.5 4.5v.6a4.5 4.5 0 0 0-4.5-4.4h-47A4.5 4.5 0 0 0 4 19.1v-.6A4.5 4.5 0 0 1 8.5 14z" style={{ fill: 'var(--folder-sheen)' }} />
    </svg>
  );
}

/** Dokumentsymbol wie in der Dateien-App: Blatt mit Eselsohr und farbigem Typ-Etikett. */
export function DocGlyph({ ext, kind, className }: { ext: string; kind: string; className?: string }) {
  const label = ext.slice(0, 4).toUpperCase();
  return (
    <svg viewBox="0 0 48 60" className={className} aria-hidden="true" focusable="false">
      <path d="M7 2h23.5L46 17.5V53a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z" strokeWidth="1" style={{ fill: 'var(--doc-paper)', stroke: 'var(--doc-edge)' }} />
      <path d="M30.5 2v11a4.5 4.5 0 0 0 4.5 4.5h11" strokeWidth="1" strokeLinejoin="round" style={{ fill: 'var(--doc-fold)', stroke: 'var(--doc-edge)' }} />
      {label ? (
        <>
          <rect x="7" y="39" width="34" height="11.5" rx="3.2" style={{ fill: `var(--doc-${kind}, var(--doc-other))` }} />
          <text x="24" y="47.4" textAnchor="middle" fontSize="8" fontWeight="700" fill="#fff" letterSpacing="0.3" fontFamily="-apple-system, system-ui, sans-serif">{label}</text>
        </>
      ) : (
        <path d="M12 26h24M12 32h24M12 38h16" strokeWidth="2" strokeLinecap="round" style={{ stroke: 'var(--doc-edge)' }} />
      )}
    </svg>
  );
}

/**
 * Das Tresor-Rad: Erkennungszeichen von Tresorfeed (App-Symbol, Entsperren). Ein Zahlenschloss-Rad mit Skala;
 * `turn` dreht das Rad (0…1), `open` lässt den Riegel aufspringen.
 */
export function VaultDial({ className, turn = 0, open = false }: { className?: string; turn?: number; open?: boolean }) {
  const ticks = Array.from({ length: 40 }, (_, i) => i);
  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="vd-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--dial-hi)' }} />
          <stop offset="1" style={{ stopColor: 'var(--dial-lo)' }} />
        </linearGradient>
      </defs>
      <circle cx="60" cy="60" r="52" fill="url(#vd-face)" />
      <circle cx="60" cy="60" r="51.5" fill="none" strokeWidth="1" style={{ stroke: 'var(--dial-rim)' }} />
      <g style={{ transform: `rotate(${turn * 360}deg)`, transformOrigin: '60px 60px' }} className="vd-wheel">
        {ticks.map((i) => (
          <line key={i} x1="60" y1={i % 5 === 0 ? 13 : 15} x2="60" y2="20" strokeWidth={i % 5 === 0 ? 2 : 1.1} strokeLinecap="round" transform={`rotate(${i * 9} 60 60)`} style={{ stroke: 'var(--dial-tick)' }} />
        ))}
        <circle cx="60" cy="60" r="30" style={{ fill: 'var(--dial-knob)' }} />
        <circle cx="60" cy="60" r="29.5" fill="none" strokeWidth="1" style={{ stroke: 'var(--dial-rim)' }} />
        <path d="M60 31.5v5.5" strokeWidth="3" strokeLinecap="round" style={{ stroke: 'var(--dial-mark)' }} />
      </g>
      <g className={`vd-lock${open ? ' open' : ''}`}>
        <path d="M52.5 59v-4a7.5 7.5 0 0 1 15 0v4" fill="none" strokeWidth="3.6" strokeLinecap="round" className="vd-shackle" style={{ stroke: 'var(--dial-glyph)' }} />
        <rect x="48.5" y="58" width="23" height="16.5" rx="4.5" style={{ fill: 'var(--dial-glyph)' }} />
      </g>
    </svg>
  );
}
