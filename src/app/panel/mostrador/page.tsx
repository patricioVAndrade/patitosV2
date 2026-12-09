import { redirect } from "next/navigation";

// El «Mostrador» se separó en «Consultar precio» y «Cobrar»: los links viejos van a Cobrar.
export default function Mostrador() {
  redirect("/panel/cobrar");
}
