import { useEffect, useRef, useState } from "react";

/**
 * After a failed submit, moves focus to the form's first `aria-invalid` input (or `data-invalid` control,
 * for an error with no input of its own) once the errors have rendered, so keyboard and screen-reader
 * users land on the problem and hear its label and error.
 */
export function useFocusFirstInvalid() {
  const formRef = useRef<HTMLFormElement>(null);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (request === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
  }, [request]);
  return {
    formRef,
    focusFirstInvalid: () => {
      setRequest((n) => n + 1);
    },
  };
}
