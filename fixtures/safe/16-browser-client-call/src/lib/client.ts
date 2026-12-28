import axios from "axios";
export const buy = (pack: string) => axios.post("/api/checkout", { pack });
export const pay = (pack: string) => api.post("/payments", { pack });
