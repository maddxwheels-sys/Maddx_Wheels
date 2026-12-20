import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog, ConfirmProvider, useConfirm } from "@/components/ConfirmDialog";

function Harness({
  onResult,
  onAction,
  options,
}: {
  onResult?: (confirmed: boolean) => void;
  onAction?: () => void;
  options?: {
    title: string;
    description: string;
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
  };
}) {
  const confirm = useConfirm();
  const [status, setStatus] = useState("idle");

  async function trigger() {
    const ok = await confirm(
      options ?? {
        title: "Delete car?",
        description: "Delete “GT-R R34”? This cannot be undone.",
        confirmLabel: "Delete car",
        cancelLabel: "Cancel",
        destructive: true,
      },
    );
    onResult?.(ok);
    if (ok) {
      onAction?.();
      setStatus("confirmed");
    } else {
      setStatus("cancelled");
    }
  }

  return (
    <div>
      <button type="button" onClick={() => void trigger()}>
        Open confirm
      </button>
      <span data-testid="status">{status}</span>
    </div>
  );
}

describe("ConfirmDialog", () => {
  it("exposes alertdialog semantics and invokes only onConfirm when confirmed", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <ConfirmDialog
        open
        title="Delete category?"
        description="Delete category “JDM”? Cars in it will stay but lose their category."
        confirmLabel="Delete category"
        cancelLabel="Cancel"
        destructive
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const dialog = screen.getByRole("alertdialog", { name: "Delete category?" });
    expect(dialog).toHaveAccessibleDescription(
      "Delete category “JDM”? Cars in it will stay but lose their category.",
    );

    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    expect(cancelBtn).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Delete category" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("invokes only onCancel when Cancel is clicked or Escape is pressed", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    const { rerender } = render(
      <ConfirmDialog
        open
        title="Cancel this order?"
        description="Cancel this order? The customer will see it as Cancelled."
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        destructive
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Keep order" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();

    rerender(
      <ConfirmDialog
        open
        title="Cancel this order?"
        description="Cancel this order? The customer will see it as Cancelled."
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        destructive
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("applies destructive styling only when destructive is true", () => {
    const { rerender } = render(
      <ConfirmDialog
        open
        title="Mark as Sold out?"
        description="Set quantity to 0? The car will be marked Sold out (not deleted)."
        confirmLabel="Set to 0"
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "Set to 0" })).toHaveClass("bg-primary");
    expect(screen.getByRole("button", { name: "Set to 0" })).not.toHaveClass("bg-destructive");

    rerender(
      <ConfirmDialog
        open
        title="Remove item?"
        description="Remove Supra MK4 from your cart?"
        confirmLabel="Remove"
        destructive
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );

    expect(screen.getByRole("button", { name: "Remove" })).toHaveClass("bg-destructive");
  });
});

describe("ConfirmProvider / useConfirm", () => {
  it("resolves true and runs the guarded action when confirmed, then restores focus", async () => {
    const onResult = vi.fn();
    const onAction = vi.fn();

    render(
      <ConfirmProvider>
        <Harness onResult={onResult} onAction={onAction} />
      </ConfirmProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Open confirm" });
    trigger.focus();
    fireEvent.click(trigger);

    expect(screen.getByRole("alertdialog", { name: "Delete car?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Delete car" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(screen.getByTestId("status")).toHaveTextContent("confirmed");
    });

    expect(onResult).toHaveBeenCalledWith(true);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(trigger).toHaveFocus();
  });

  it("resolves false and skips the guarded action when cancelled", async () => {
    const onResult = vi.fn();
    const onAction = vi.fn();

    render(
      <ConfirmProvider>
        <Harness onResult={onResult} onAction={onAction} />
      </ConfirmProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Open confirm" });
    trigger.focus();
    fireEvent.click(trigger);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(screen.getByTestId("status")).toHaveTextContent("cancelled");
    });

    expect(onResult).toHaveBeenCalledWith(false);
    expect(onAction).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("resolves false and skips the guarded action when dismissed with Escape", async () => {
    const onResult = vi.fn();
    const onAction = vi.fn();

    render(
      <ConfirmProvider>
        <Harness onResult={onResult} onAction={onAction} />
      </ConfirmProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open confirm" }));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
      expect(screen.getByTestId("status")).toHaveTextContent("cancelled");
    });

    expect(onResult).toHaveBeenCalledWith(false);
    expect(onAction).not.toHaveBeenCalled();
  });

  it("settles a previous pending confirmation as false when a new confirmation opens", async () => {
    const results: Array<[string, boolean]> = [];

    function DoubleHarness() {
      const confirm = useConfirm();
      return (
        <button
          type="button"
          onClick={() => {
            void confirm({ title: "First?", description: "First prompt" }).then((ok) =>
              results.push(["first", ok]),
            );
            void confirm({ title: "Second?", description: "Second prompt" }).then((ok) =>
              results.push(["second", ok]),
            );
          }}
        >
          Trigger both
        </button>
      );
    }

    render(
      <ConfirmProvider>
        <DoubleHarness />
      </ConfirmProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Trigger both" }));
    expect(screen.getByRole("alertdialog", { name: "Second?" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    await waitFor(() => {
      expect(results).toEqual([
        ["first", false],
        ["second", true],
      ]);
    });
  });

  it("resolves pending confirmation as false if the provider unmounts", async () => {
    const onResult = vi.fn();

    const { unmount } = render(
      <ConfirmProvider>
        <Harness onResult={onResult} />
      </ConfirmProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Open confirm" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    unmount();

    await waitFor(() => {
      expect(onResult).toHaveBeenCalledWith(false);
    });
  });

  it("throws a clear error when useConfirm is used outside ConfirmProvider", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect(() => render(<Harness />)).toThrow("useConfirm must be used within a ConfirmProvider");
    } finally {
      spy.mockRestore();
    }
  });
});
