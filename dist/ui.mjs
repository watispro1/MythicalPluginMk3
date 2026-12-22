// ES module entry: re-exports the CommonJS build so both share one instance.
import cjs from "./ui.js";

export const {
  confirmButtons,
  defineModal,
  pagedSelectMenu,
  paginateItems,
  paginationButtons,
  readModalFields,
} = cjs;
