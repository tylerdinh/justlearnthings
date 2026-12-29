import { redirect } from "next/navigation";

export default function FlashcardsIndex() {
	redirect("/flashcards/new");
}
