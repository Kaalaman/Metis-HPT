import type { FastifyInstance } from "fastify";
import type { TodoDto } from "../../../shared/todo.ts";
import { userOf, type AppContext } from "../context.ts";
import { createTodo, deleteErledigte, deleteTodo, listTodos, updateTodo } from "../store/todo.ts";

/** Routen des To-do der Startseite (siehe shared/todo.ts). */
export async function todoRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db } = ctx;
  app.get("/api/todo", async (): Promise<TodoDto[]> => listTodos(db));
  app.post("/api/todo", async (request): Promise<TodoDto> => createTodo(db, request.body, userOf(request)));
  app.put<{ Params: { id: string } }>("/api/todo/:id", async (request): Promise<TodoDto> => updateTodo(db, request.params.id, request.body, userOf(request)));
  app.delete<{ Params: { id: string } }>("/api/todo/:id", async (request, reply) => {
    deleteTodo(db, request.params.id);
    return reply.status(204).send();
  });
  app.delete("/api/todo/erledigte", async (): Promise<{ geloescht: number }> => ({ geloescht: deleteErledigte(db) }));
}
