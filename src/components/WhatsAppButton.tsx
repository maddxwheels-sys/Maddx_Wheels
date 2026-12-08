import { useLocation } from "@tanstack/react-router";
import { useCart } from "@/components/CartProvider";

const WHATSAPP_URL = "https://wa.me/917538814239?text=Hi%20Maddx%20Wheels%2C%20I%20have%20a%20query";
const CART_BAR_HIDDEN_PATHS = new Set(["/cart", "/admin", "/account"]);

export function WhatsAppButton() {
  const cart = useCart();
  const { pathname } = useLocation();
  const cartBarVisible = cart.count > 0 && !CART_BAR_HIDDEN_PATHS.has(pathname);

  return (
    <a
      href={WHATSAPP_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat on WhatsApp"
      title="Chat on WhatsApp"
      className={`fixed right-4 z-30 flex h-12 w-12 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg transition hover:scale-105 hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#25D366] sm:right-6 sm:h-14 sm:w-14 ${
        cartBarVisible ? "bottom-20 sm:bottom-24 lg:bottom-6" : "bottom-4 sm:bottom-6"
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 32 32"
        className="h-6 w-6 fill-current sm:h-7 sm:w-7"
      >
        <path d="M16.004 2.667C8.64 2.667 2.667 8.64 2.667 16.004c0 2.353.615 4.65 1.784 6.675L2.55 29.45l6.942-1.821a13.28 13.28 0 0 0 6.512 1.708h.005c7.362 0 13.336-5.974 13.336-13.337 0-3.562-1.387-6.912-3.905-9.43a13.25 13.25 0 0 0-9.436-3.903Zm0 24.427h-.004a11.06 11.06 0 0 1-5.64-1.544l-.405-.24-4.12 1.08 1.1-4.017-.264-.42a11.05 11.05 0 0 1-1.694-5.949c0-6.105 4.967-11.072 11.074-11.072 2.957 0 5.736 1.153 7.826 3.245a11 11 0 0 1 3.242 7.828c0 6.105-4.968 11.072-11.115 11.089Zm6.073-8.294c-.333-.167-1.969-.972-2.274-1.083-.305-.111-.527-.167-.749.167-.222.333-.86 1.083-1.054 1.305-.194.222-.388.25-.721.083-.333-.167-1.406-.518-2.678-1.652-.99-.883-1.658-1.974-1.852-2.307-.194-.333-.021-.513.146-.68.15-.149.333-.388.499-.583.167-.194.222-.333.333-.555.111-.222.055-.417-.028-.583-.083-.167-.749-1.804-1.026-2.47-.27-.649-.544-.561-.749-.571l-.638-.011c-.222 0-.583.083-.888.417-.305.333-1.165 1.139-1.165 2.776 0 1.637 1.193 3.219 1.359 3.441.167.222 2.347 3.584 5.686 5.025.794.343 1.414.548 1.897.701.797.253 1.523.217 2.096.132.64-.096 1.969-.805 2.246-1.582.277-.777.277-1.443.194-1.582-.083-.139-.305-.222-.638-.389Z" />
      </svg>
    </a>
  );
}
