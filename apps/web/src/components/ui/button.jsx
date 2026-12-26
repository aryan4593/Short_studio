import { cva } from "class-variance-authority";
import { cn } from "../../utils/cn.js";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-violet-600 text-white shadow-sm hover:bg-violet-700",
        secondary: "border border-zinc-200 bg-white text-zinc-800 hover:bg-violet-50",
        ghost: "text-zinc-600 hover:bg-violet-50 hover:text-violet-700",
      },
      size: {
        default: "h-10 px-4",
        small: "h-8 rounded-lg px-3 text-xs",
        icon: "size-10",
      },
    },
    defaultVariants: { variant: "primary", size: "default" },
  },
);

export function Button({ className, variant, size, ...props }) {
  return <button className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
