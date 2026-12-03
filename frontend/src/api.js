import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "https://project-management-platform-ptef.onrender.com/api",
});

api.interceptors.request.use((config) => {
  const access = localStorage.getItem("access");
  if (access) config.headers.Authorization = `Bearer ${access}`;
  return config;
});

export function errorMessage(error) {
  const data = error.response?.data;
  if (!data) return "Could not connect to the server. Please try again.";
  if (typeof data === "string") return data;
  return Object.entries(data)
    .map(([field, messages]) => `${field}: ${Array.isArray(messages) ? messages.join(", ") : messages}`)
    .join(" ");
}

export default api;
