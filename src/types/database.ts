// Generado por scripts/gen-db-types.mjs a partir de supabase/migrations. No editar a mano.
// Regenerar: TEST_DATABASE_URL=postgres://... npm run db:types

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  __InternalSupabase: { PostgrestVersion: "12" };
  public: {
    Tables: {
      audit_logs: {
        Row: {
          id: number;
          tenant_id: string | null;
          actor_id: string | null;
          action: string;
          entity: string;
          entity_id: string | null;
          old_data: Json | null;
          new_data: Json | null;
          metadata: Json | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          tenant_id?: string | null;
          actor_id?: string | null;
          action: string;
          entity: string;
          entity_id?: string | null;
          old_data?: Json | null;
          new_data?: Json | null;
          metadata?: Json | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          tenant_id?: string | null;
          actor_id?: string | null;
          action?: string;
          entity?: string;
          entity_id?: string | null;
          old_data?: Json | null;
          new_data?: Json | null;
          metadata?: Json | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "audit_logs_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      automation_jobs: {
        Row: {
          id: string;
          tenant_id: string;
          rule_id: string | null;
          template_id: string;
          event: "repair_status_changed" | "repair_ready_reminder" | "warranty_expiring" | "manual";
          repair_order_id: string | null;
          customer_id: string;
          warranty_id: string | null;
          dedupe_key: string;
          status: "pending" | "processing" | "sent" | "failed" | "skipped" | "canceled";
          run_at: string;
          attempts: number;
          max_attempts: number;
          locked_until: string | null;
          last_error: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          rule_id?: string | null;
          template_id: string;
          event: "repair_status_changed" | "repair_ready_reminder" | "warranty_expiring" | "manual";
          repair_order_id?: string | null;
          customer_id: string;
          warranty_id?: string | null;
          dedupe_key: string;
          status?: "pending" | "processing" | "sent" | "failed" | "skipped" | "canceled";
          run_at?: string;
          attempts?: number;
          max_attempts?: number;
          locked_until?: string | null;
          last_error?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          rule_id?: string | null;
          template_id?: string;
          event?: "repair_status_changed" | "repair_ready_reminder" | "warranty_expiring" | "manual";
          repair_order_id?: string | null;
          customer_id?: string;
          warranty_id?: string | null;
          dedupe_key?: string;
          status?: "pending" | "processing" | "sent" | "failed" | "skipped" | "canceled";
          run_at?: string;
          attempts?: number;
          max_attempts?: number;
          locked_until?: string | null;
          last_error?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "automation_jobs_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
          { foreignKeyName: "automation_jobs_repair_order_id_fkey"; columns: ["repair_order_id"]; isOneToOne: false; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "automation_jobs_rule_id_fkey"; columns: ["rule_id"]; isOneToOne: false; referencedRelation: "automation_rules"; referencedColumns: ["id"] },
          { foreignKeyName: "automation_jobs_template_id_fkey"; columns: ["template_id"]; isOneToOne: false; referencedRelation: "message_templates"; referencedColumns: ["id"] },
          { foreignKeyName: "automation_jobs_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
          { foreignKeyName: "automation_jobs_warranty_id_fkey"; columns: ["warranty_id"]; isOneToOne: false; referencedRelation: "warranties"; referencedColumns: ["id"] },
        ];
      };
      automation_rules: {
        Row: {
          id: string;
          tenant_id: string;
          key: string | null;
          name: string;
          event: "repair_status_changed" | "repair_ready_reminder" | "warranty_expiring";
          status_filter: "received" | "diagnosing" | "quote_sent" | "awaiting_approval" | "awaiting_parts" | "repairing" | "testing" | "ready" | "delivered" | "canceled" | null;
          days: number | null;
          delay_minutes: number;
          template_id: string;
          enabled: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          key?: string | null;
          name: string;
          event: "repair_status_changed" | "repair_ready_reminder" | "warranty_expiring";
          status_filter?: "received" | "diagnosing" | "quote_sent" | "awaiting_approval" | "awaiting_parts" | "repairing" | "testing" | "ready" | "delivered" | "canceled" | null;
          days?: number | null;
          delay_minutes?: number;
          template_id: string;
          enabled?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          key?: string | null;
          name?: string;
          event?: "repair_status_changed" | "repair_ready_reminder" | "warranty_expiring";
          status_filter?: "received" | "diagnosing" | "quote_sent" | "awaiting_approval" | "awaiting_parts" | "repairing" | "testing" | "ready" | "delivered" | "canceled" | null;
          days?: number | null;
          delay_minutes?: number;
          template_id?: string;
          enabled?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "automation_rules_template_id_fkey"; columns: ["template_id"]; isOneToOne: false; referencedRelation: "message_templates"; referencedColumns: ["id"] },
          { foreignKeyName: "automation_rules_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      cash_registers: {
        Row: {
          id: string;
          tenant_id: string;
          opened_at: string;
          opened_by: string | null;
          opening_amount: number;
          closed_at: string | null;
          closed_by: string | null;
          expected_amount: number | null;
          counted_amount: number | null;
          difference: number | null;
          notes: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          opened_at?: string;
          opened_by?: string | null;
          opening_amount?: number;
          closed_at?: string | null;
          closed_by?: string | null;
          expected_amount?: number | null;
          counted_amount?: number | null;
          difference?: number | null;
          notes?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          opened_at?: string;
          opened_by?: string | null;
          opening_amount?: number;
          closed_at?: string | null;
          closed_by?: string | null;
          expected_amount?: number | null;
          counted_amount?: number | null;
          difference?: number | null;
          notes?: string | null;
        };
        Relationships: [
          { foreignKeyName: "cash_registers_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      categories: {
        Row: {
          id: string;
          tenant_id: string;
          name: string;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          name: string;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          name?: string;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "categories_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      customers: {
        Row: {
          id: string;
          tenant_id: string;
          full_name: string;
          phone: string | null;
          phone_normalized: string | null;
          email: string | null;
          document_id: string | null;
          notes: string | null;
          tags: string[];
          segment: "regular" | "frequent" | "vip" | "business" | "problematic";
          contact_preference: "whatsapp" | "phone" | "email" | "none";
          marketing_consent: boolean;
          marketing_consent_at: string | null;
          referred_by: string | null;
          search: string | null;
          archived_at: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          full_name: string;
          phone?: string | null;
          phone_normalized?: never;
          email?: string | null;
          document_id?: string | null;
          notes?: string | null;
          tags?: string[];
          segment?: "regular" | "frequent" | "vip" | "business" | "problematic";
          contact_preference?: "whatsapp" | "phone" | "email" | "none";
          marketing_consent?: boolean;
          marketing_consent_at?: string | null;
          referred_by?: string | null;
          search?: never;
          archived_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          full_name?: string;
          phone?: string | null;
          phone_normalized?: never;
          email?: string | null;
          document_id?: string | null;
          notes?: string | null;
          tags?: string[];
          segment?: "regular" | "frequent" | "vip" | "business" | "problematic";
          contact_preference?: "whatsapp" | "phone" | "email" | "none";
          marketing_consent?: boolean;
          marketing_consent_at?: string | null;
          referred_by?: string | null;
          search?: never;
          archived_at?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "customers_referred_by_fkey"; columns: ["referred_by"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
          { foreignKeyName: "customers_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      devices: {
        Row: {
          id: string;
          tenant_id: string;
          customer_id: string;
          brand: string;
          model: string;
          color: string | null;
          imei: string | null;
          serial_number: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          customer_id: string;
          brand: string;
          model: string;
          color?: string | null;
          imei?: string | null;
          serial_number?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          customer_id?: string;
          brand?: string;
          model?: string;
          color?: string | null;
          imei?: string | null;
          serial_number?: string | null;
          notes?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "devices_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
          { foreignKeyName: "devices_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      expenses: {
        Row: {
          id: string;
          tenant_id: string;
          category: "parts_purchase" | "rent" | "utilities" | "salaries" | "taxes" | "tools" | "marketing" | "software" | "transport" | "withdrawal" | "other";
          scope: "business" | "personal";
          description: string;
          amount: number;
          spent_at: string;
          method_id: string;
          cash_register_id: string | null;
          supplier_id: string | null;
          purchase_id: string | null;
          voided_at: string | null;
          voided_by: string | null;
          void_reason: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          category: "parts_purchase" | "rent" | "utilities" | "salaries" | "taxes" | "tools" | "marketing" | "software" | "transport" | "withdrawal" | "other";
          scope?: "business" | "personal";
          description: string;
          amount: number;
          spent_at?: string;
          method_id: string;
          cash_register_id?: string | null;
          supplier_id?: string | null;
          purchase_id?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          category?: "parts_purchase" | "rent" | "utilities" | "salaries" | "taxes" | "tools" | "marketing" | "software" | "transport" | "withdrawal" | "other";
          scope?: "business" | "personal";
          description?: string;
          amount?: number;
          spent_at?: string;
          method_id?: string;
          cash_register_id?: string | null;
          supplier_id?: string | null;
          purchase_id?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "expenses_cash_register_id_fkey"; columns: ["cash_register_id"]; isOneToOne: false; referencedRelation: "cash_registers"; referencedColumns: ["id"] },
          { foreignKeyName: "expenses_method_id_fkey"; columns: ["method_id"]; isOneToOne: false; referencedRelation: "payment_methods"; referencedColumns: ["id"] },
          { foreignKeyName: "expenses_purchase_id_fkey"; columns: ["purchase_id"]; isOneToOne: false; referencedRelation: "purchases"; referencedColumns: ["id"] },
          { foreignKeyName: "expenses_supplier_id_fkey"; columns: ["supplier_id"]; isOneToOne: false; referencedRelation: "suppliers"; referencedColumns: ["id"] },
          { foreignKeyName: "expenses_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      invitations: {
        Row: {
          id: string;
          tenant_id: string;
          email: string;
          role_id: string;
          token_hash: string;
          invited_by: string | null;
          expires_at: string;
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          email: string;
          role_id: string;
          token_hash: string;
          invited_by?: string | null;
          expires_at?: string;
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          email?: string;
          role_id?: string;
          token_hash?: string;
          invited_by?: string | null;
          expires_at?: string;
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "invitations_role_id_fkey"; columns: ["role_id"]; isOneToOne: false; referencedRelation: "roles"; referencedColumns: ["id"] },
          { foreignKeyName: "invitations_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      message_logs: {
        Row: {
          id: string;
          tenant_id: string;
          job_id: string | null;
          customer_id: string | null;
          repair_order_id: string | null;
          channel: string;
          to_phone: string;
          body: string;
          provider_message_id: string;
          status: "sent" | "delivered" | "read" | "failed";
          error: string | null;
          sent_at: string;
          status_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          job_id?: string | null;
          customer_id?: string | null;
          repair_order_id?: string | null;
          channel?: string;
          to_phone: string;
          body: string;
          provider_message_id: string;
          status?: "sent" | "delivered" | "read" | "failed";
          error?: string | null;
          sent_at?: string;
          status_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          job_id?: string | null;
          customer_id?: string | null;
          repair_order_id?: string | null;
          channel?: string;
          to_phone?: string;
          body?: string;
          provider_message_id?: string;
          status?: "sent" | "delivered" | "read" | "failed";
          error?: string | null;
          sent_at?: string;
          status_at?: string;
        };
        Relationships: [
          { foreignKeyName: "message_logs_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
          { foreignKeyName: "message_logs_job_id_fkey"; columns: ["job_id"]; isOneToOne: false; referencedRelation: "automation_jobs"; referencedColumns: ["id"] },
          { foreignKeyName: "message_logs_repair_order_id_fkey"; columns: ["repair_order_id"]; isOneToOne: false; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "message_logs_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      message_templates: {
        Row: {
          id: string;
          tenant_id: string;
          key: string | null;
          name: string;
          body: string;
          wa_template_name: string | null;
          wa_language: string;
          active: boolean;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          key?: string | null;
          name: string;
          body: string;
          wa_template_name?: string | null;
          wa_language?: string;
          active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          key?: string | null;
          name?: string;
          body?: string;
          wa_template_name?: string | null;
          wa_language?: string;
          active?: boolean;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "message_templates_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      notifications: {
        Row: {
          id: string;
          tenant_id: string;
          user_id: string;
          kind: "repair_assigned" | "low_stock" | "message_failed" | "whatsapp_error";
          title: string;
          body: string | null;
          link: string | null;
          read_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          user_id: string;
          kind: "repair_assigned" | "low_stock" | "message_failed" | "whatsapp_error";
          title: string;
          body?: string | null;
          link?: string | null;
          read_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          user_id?: string;
          kind?: "repair_assigned" | "low_stock" | "message_failed" | "whatsapp_error";
          title?: string;
          body?: string | null;
          link?: string | null;
          read_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "notifications_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      payment_methods: {
        Row: {
          id: string;
          tenant_id: string;
          kind: "cash" | "transfer" | "mercadopago" | "card" | "other";
          name: string;
          is_active: boolean;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          kind: "cash" | "transfer" | "mercadopago" | "card" | "other";
          name: string;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          kind?: "cash" | "transfer" | "mercadopago" | "card" | "other";
          name?: string;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "payment_methods_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      payments: {
        Row: {
          id: string;
          tenant_id: string;
          repair_order_id: string | null;
          sale_id: string | null;
          customer_id: string | null;
          amount: number;
          method_id: string;
          paid_at: string;
          cash_register_id: string | null;
          reference: string | null;
          notes: string | null;
          idempotency_key: string | null;
          voided_at: string | null;
          voided_by: string | null;
          void_reason: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          repair_order_id?: string | null;
          sale_id?: string | null;
          customer_id?: string | null;
          amount: number;
          method_id: string;
          paid_at?: string;
          cash_register_id?: string | null;
          reference?: string | null;
          notes?: string | null;
          idempotency_key?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          repair_order_id?: string | null;
          sale_id?: string | null;
          customer_id?: string | null;
          amount?: number;
          method_id?: string;
          paid_at?: string;
          cash_register_id?: string | null;
          reference?: string | null;
          notes?: string | null;
          idempotency_key?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
          void_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "payments_cash_register_id_fkey"; columns: ["cash_register_id"]; isOneToOne: false; referencedRelation: "cash_registers"; referencedColumns: ["id"] },
          { foreignKeyName: "payments_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
          { foreignKeyName: "payments_method_id_fkey"; columns: ["method_id"]; isOneToOne: false; referencedRelation: "payment_methods"; referencedColumns: ["id"] },
          { foreignKeyName: "payments_repair_order_id_fkey"; columns: ["repair_order_id"]; isOneToOne: false; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "payments_sale_id_fkey"; columns: ["sale_id"]; isOneToOne: false; referencedRelation: "sales"; referencedColumns: ["id"] },
          { foreignKeyName: "payments_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      permissions: {
        Row: {
          key: string;
          module: string;
          description: string;
        };
        Insert: {
          key: string;
          module: string;
          description: string;
        };
        Update: {
          key?: string;
          module?: string;
          description?: string;
        };
        Relationships: [
        ];
      };
      platform_admins: {
        Row: {
          user_id: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          created_at?: string;
        };
        Update: {
          user_id?: string;
          created_at?: string;
        };
        Relationships: [
        ];
      };
      platform_settings: {
        Row: {
          key: string;
          value: Json;
          updated_at: string;
        };
        Insert: {
          key: string;
          value: Json;
          updated_at?: string;
        };
        Update: {
          key?: string;
          value?: Json;
          updated_at?: string;
        };
        Relationships: [
        ];
      };
      portal_tokens: {
        Row: {
          id: string;
          tenant_id: string;
          repair_order_id: string;
          token_hash: string;
          expires_at: string;
          revoked_at: string | null;
          revoked_by: string | null;
          view_count: number;
          last_viewed_at: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          repair_order_id: string;
          token_hash: string;
          expires_at: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          view_count?: number;
          last_viewed_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          repair_order_id?: string;
          token_hash?: string;
          expires_at?: string;
          revoked_at?: string | null;
          revoked_by?: string | null;
          view_count?: number;
          last_viewed_at?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "portal_tokens_repair_order_id_fkey"; columns: ["repair_order_id"]; isOneToOne: false; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "portal_tokens_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      products: {
        Row: {
          id: string;
          tenant_id: string;
          sku: string | null;
          name: string;
          category_id: string | null;
          compatible_brand: string | null;
          compatible_model: string | null;
          supplier_id: string | null;
          purchase_price: number;
          avg_cost: number;
          sale_price: number;
          stock: number;
          min_stock: number;
          location: string | null;
          is_active: boolean;
          search: string | null;
          created_at: string;
          updated_at: string;
          low_stock: boolean | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          sku?: string | null;
          name: string;
          category_id?: string | null;
          compatible_brand?: string | null;
          compatible_model?: string | null;
          supplier_id?: string | null;
          purchase_price?: number;
          avg_cost?: number;
          sale_price?: number;
          stock?: number;
          min_stock?: number;
          location?: string | null;
          is_active?: boolean;
          search?: never;
          created_at?: string;
          updated_at?: string;
          low_stock?: never;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          sku?: string | null;
          name?: string;
          category_id?: string | null;
          compatible_brand?: string | null;
          compatible_model?: string | null;
          supplier_id?: string | null;
          purchase_price?: number;
          avg_cost?: number;
          sale_price?: number;
          stock?: number;
          min_stock?: number;
          location?: string | null;
          is_active?: boolean;
          search?: never;
          created_at?: string;
          updated_at?: string;
          low_stock?: never;
        };
        Relationships: [
          { foreignKeyName: "products_category_id_fkey"; columns: ["category_id"]; isOneToOne: false; referencedRelation: "categories"; referencedColumns: ["id"] },
          { foreignKeyName: "products_supplier_id_fkey"; columns: ["supplier_id"]; isOneToOne: false; referencedRelation: "suppliers"; referencedColumns: ["id"] },
          { foreignKeyName: "products_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      profiles: {
        Row: {
          id: string;
          email: string | null;
          full_name: string | null;
          phone: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          full_name?: string | null;
          phone?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string | null;
          full_name?: string | null;
          phone?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        ];
      };
      purchase_items: {
        Row: {
          id: string;
          tenant_id: string;
          purchase_id: string;
          product_id: string;
          quantity: number;
          unit_cost: number;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          purchase_id: string;
          product_id: string;
          quantity: number;
          unit_cost: number;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          purchase_id?: string;
          product_id?: string;
          quantity?: number;
          unit_cost?: number;
        };
        Relationships: [
          { foreignKeyName: "purchase_items_product_id_fkey"; columns: ["product_id"]; isOneToOne: false; referencedRelation: "products"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_items_purchase_id_fkey"; columns: ["purchase_id"]; isOneToOne: false; referencedRelation: "purchases"; referencedColumns: ["id"] },
          { foreignKeyName: "purchase_items_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      purchases: {
        Row: {
          id: string;
          tenant_id: string;
          number: string;
          supplier_id: string | null;
          purchased_at: string;
          invoice_ref: string | null;
          total: number;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          status: "completed" | "voided";
          voided_at: string | null;
          voided_by: string | null;
          void_reason: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          number: string;
          supplier_id?: string | null;
          purchased_at?: string;
          invoice_ref?: string | null;
          total?: number;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          status?: "completed" | "voided";
          voided_at?: string | null;
          voided_by?: string | null;
          void_reason?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          number?: string;
          supplier_id?: string | null;
          purchased_at?: string;
          invoice_ref?: string | null;
          total?: number;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          status?: "completed" | "voided";
          voided_at?: string | null;
          voided_by?: string | null;
          void_reason?: string | null;
        };
        Relationships: [
          { foreignKeyName: "purchases_supplier_id_fkey"; columns: ["supplier_id"]; isOneToOne: false; referencedRelation: "suppliers"; referencedColumns: ["id"] },
          { foreignKeyName: "purchases_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      repair_orders: {
        Row: {
          id: string;
          tenant_id: string;
          seq: number;
          order_number: string;
          customer_id: string;
          device_id: string;
          contact_phone: string | null;
          status: "received" | "diagnosing" | "quote_sent" | "awaiting_approval" | "awaiting_parts" | "repairing" | "testing" | "ready" | "delivered" | "canceled";
          intake_condition: string | null;
          accessories: string | null;
          reported_issue: string;
          diagnosis: string | null;
          work_performed: string | null;
          service_type: string | null;
          labor_cost: number;
          parts_cost: number;
          quoted_price: number | null;
          final_price: number | null;
          amount_paid: number;
          technician_id: string | null;
          received_at: string;
          estimated_delivery_at: string | null;
          delivered_at: string | null;
          quote_approved_at: string | null;
          customer_accepted_at: string | null;
          delivered_with_debt_by: string | null;
          canceled_reason: string | null;
          warranty_policy_id: string | null;
          warranty_days: number;
          notes: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
          intake_signature_path: string | null;
          intake_signed_at: string | null;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          seq: number;
          order_number: string;
          customer_id: string;
          device_id: string;
          contact_phone?: string | null;
          status?: "received" | "diagnosing" | "quote_sent" | "awaiting_approval" | "awaiting_parts" | "repairing" | "testing" | "ready" | "delivered" | "canceled";
          intake_condition?: string | null;
          accessories?: string | null;
          reported_issue: string;
          diagnosis?: string | null;
          work_performed?: string | null;
          service_type?: string | null;
          labor_cost?: number;
          parts_cost?: number;
          quoted_price?: number | null;
          final_price?: number | null;
          amount_paid?: number;
          technician_id?: string | null;
          received_at?: string;
          estimated_delivery_at?: string | null;
          delivered_at?: string | null;
          quote_approved_at?: string | null;
          customer_accepted_at?: string | null;
          delivered_with_debt_by?: string | null;
          canceled_reason?: string | null;
          warranty_policy_id?: string | null;
          warranty_days?: number;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          intake_signature_path?: string | null;
          intake_signed_at?: string | null;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          seq?: number;
          order_number?: string;
          customer_id?: string;
          device_id?: string;
          contact_phone?: string | null;
          status?: "received" | "diagnosing" | "quote_sent" | "awaiting_approval" | "awaiting_parts" | "repairing" | "testing" | "ready" | "delivered" | "canceled";
          intake_condition?: string | null;
          accessories?: string | null;
          reported_issue?: string;
          diagnosis?: string | null;
          work_performed?: string | null;
          service_type?: string | null;
          labor_cost?: number;
          parts_cost?: number;
          quoted_price?: number | null;
          final_price?: number | null;
          amount_paid?: number;
          technician_id?: string | null;
          received_at?: string;
          estimated_delivery_at?: string | null;
          delivered_at?: string | null;
          quote_approved_at?: string | null;
          customer_accepted_at?: string | null;
          delivered_with_debt_by?: string | null;
          canceled_reason?: string | null;
          warranty_policy_id?: string | null;
          warranty_days?: number;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          intake_signature_path?: string | null;
          intake_signed_at?: string | null;
        };
        Relationships: [
          { foreignKeyName: "repair_orders_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
          { foreignKeyName: "repair_orders_device_id_fkey"; columns: ["device_id"]; isOneToOne: false; referencedRelation: "devices"; referencedColumns: ["id"] },
          { foreignKeyName: "repair_orders_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
          { foreignKeyName: "repair_orders_warranty_policy_id_fkey"; columns: ["warranty_policy_id"]; isOneToOne: false; referencedRelation: "warranty_policies"; referencedColumns: ["id"] },
        ];
      };
      repair_parts: {
        Row: {
          id: string;
          tenant_id: string;
          repair_order_id: string;
          product_id: string | null;
          description: string;
          quantity: number;
          unit_cost: number;
          unit_price: number;
          stock_movement_id: string | null;
          reverted_at: string | null;
          reverted_by: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          repair_order_id: string;
          product_id?: string | null;
          description: string;
          quantity: number;
          unit_cost?: number;
          unit_price?: number;
          stock_movement_id?: string | null;
          reverted_at?: string | null;
          reverted_by?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          repair_order_id?: string;
          product_id?: string | null;
          description?: string;
          quantity?: number;
          unit_cost?: number;
          unit_price?: number;
          stock_movement_id?: string | null;
          reverted_at?: string | null;
          reverted_by?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "repair_parts_product_id_fkey"; columns: ["product_id"]; isOneToOne: false; referencedRelation: "products"; referencedColumns: ["id"] },
          { foreignKeyName: "repair_parts_repair_order_id_fkey"; columns: ["repair_order_id"]; isOneToOne: false; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "repair_parts_stock_movement_id_fkey"; columns: ["stock_movement_id"]; isOneToOne: false; referencedRelation: "stock_movements"; referencedColumns: ["id"] },
          { foreignKeyName: "repair_parts_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      repair_photos: {
        Row: {
          id: string;
          tenant_id: string;
          repair_order_id: string;
          storage_path: string;
          kind: "intake" | "diagnosis" | "delivery" | "other";
          caption: string | null;
          size_bytes: number | null;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          repair_order_id: string;
          storage_path: string;
          kind?: "intake" | "diagnosis" | "delivery" | "other";
          caption?: string | null;
          size_bytes?: number | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          repair_order_id?: string;
          storage_path?: string;
          kind?: "intake" | "diagnosis" | "delivery" | "other";
          caption?: string | null;
          size_bytes?: number | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "repair_photos_repair_order_id_fkey"; columns: ["repair_order_id"]; isOneToOne: false; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "repair_photos_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      repair_status_history: {
        Row: {
          id: number;
          tenant_id: string;
          repair_order_id: string;
          from_status: string | null;
          to_status: string;
          note: string | null;
          changed_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: number;
          tenant_id: string;
          repair_order_id: string;
          from_status?: string | null;
          to_status: string;
          note?: string | null;
          changed_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: number;
          tenant_id?: string;
          repair_order_id?: string;
          from_status?: string | null;
          to_status?: string;
          note?: string | null;
          changed_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "repair_status_history_repair_order_id_fkey"; columns: ["repair_order_id"]; isOneToOne: false; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "repair_status_history_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      role_permissions: {
        Row: {
          role_id: string;
          permission_key: string;
        };
        Insert: {
          role_id: string;
          permission_key: string;
        };
        Update: {
          role_id?: string;
          permission_key?: string;
        };
        Relationships: [
          { foreignKeyName: "role_permissions_permission_key_fkey"; columns: ["permission_key"]; isOneToOne: false; referencedRelation: "permissions"; referencedColumns: ["key"] },
          { foreignKeyName: "role_permissions_role_id_fkey"; columns: ["role_id"]; isOneToOne: false; referencedRelation: "roles"; referencedColumns: ["id"] },
        ];
      };
      roles: {
        Row: {
          id: string;
          tenant_id: string | null;
          key: string;
          name: string;
          description: string | null;
          is_system: boolean;
          rank: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id?: string | null;
          key: string;
          name: string;
          description?: string | null;
          is_system?: boolean;
          rank?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string | null;
          key?: string;
          name?: string;
          description?: string | null;
          is_system?: boolean;
          rank?: number;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "roles_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      sale_items: {
        Row: {
          id: string;
          tenant_id: string;
          sale_id: string;
          product_id: string | null;
          description: string;
          quantity: number;
          unit_price: number;
          unit_cost: number;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          sale_id: string;
          product_id?: string | null;
          description: string;
          quantity: number;
          unit_price: number;
          unit_cost?: number;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          sale_id?: string;
          product_id?: string | null;
          description?: string;
          quantity?: number;
          unit_price?: number;
          unit_cost?: number;
        };
        Relationships: [
          { foreignKeyName: "sale_items_product_id_fkey"; columns: ["product_id"]; isOneToOne: false; referencedRelation: "products"; referencedColumns: ["id"] },
          { foreignKeyName: "sale_items_sale_id_fkey"; columns: ["sale_id"]; isOneToOne: false; referencedRelation: "sales"; referencedColumns: ["id"] },
          { foreignKeyName: "sale_items_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      sales: {
        Row: {
          id: string;
          tenant_id: string;
          number: string;
          customer_id: string | null;
          sold_at: string;
          total: number;
          cost_total: number;
          status: "completed" | "voided";
          voided_at: string | null;
          void_reason: string | null;
          notes: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          number: string;
          customer_id?: string | null;
          sold_at?: string;
          total: number;
          cost_total?: number;
          status?: "completed" | "voided";
          voided_at?: string | null;
          void_reason?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          number?: string;
          customer_id?: string | null;
          sold_at?: string;
          total?: number;
          cost_total?: number;
          status?: "completed" | "voided";
          voided_at?: string | null;
          void_reason?: string | null;
          notes?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "sales_customer_id_fkey"; columns: ["customer_id"]; isOneToOne: false; referencedRelation: "customers"; referencedColumns: ["id"] },
          { foreignKeyName: "sales_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      stock_movements: {
        Row: {
          id: string;
          tenant_id: string;
          product_id: string;
          kind: "initial" | "purchase" | "purchase_return" | "sale" | "sale_return" | "repair_use" | "repair_return" | "adjustment";
          quantity: number;
          unit_cost: number;
          balance_after: number;
          reference_type: "repair_part" | "purchase" | "sale" | null;
          reference_id: string | null;
          note: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          product_id: string;
          kind: "initial" | "purchase" | "purchase_return" | "sale" | "sale_return" | "repair_use" | "repair_return" | "adjustment";
          quantity: number;
          unit_cost?: number;
          balance_after: number;
          reference_type?: "repair_part" | "purchase" | "sale" | null;
          reference_id?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          product_id?: string;
          kind?: "initial" | "purchase" | "purchase_return" | "sale" | "sale_return" | "repair_use" | "repair_return" | "adjustment";
          quantity?: number;
          unit_cost?: number;
          balance_after?: number;
          reference_type?: "repair_part" | "purchase" | "sale" | null;
          reference_id?: string | null;
          note?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "stock_movements_product_id_fkey"; columns: ["product_id"]; isOneToOne: false; referencedRelation: "products"; referencedColumns: ["id"] },
          { foreignKeyName: "stock_movements_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      subscription_plans: {
        Row: {
          id: string;
          code: string;
          name: string;
          description: string | null;
          price: number;
          currency: string;
          billing_interval: string;
          limits: Json;
          features: string[];
          is_active: boolean;
          is_public: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          name: string;
          description?: string | null;
          price?: number;
          currency?: string;
          billing_interval?: string;
          limits?: Json;
          features?: string[];
          is_active?: boolean;
          is_public?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          name?: string;
          description?: string | null;
          price?: number;
          currency?: string;
          billing_interval?: string;
          limits?: Json;
          features?: string[];
          is_active?: boolean;
          is_public?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        ];
      };
      subscriptions: {
        Row: {
          id: string;
          tenant_id: string;
          plan_id: string;
          status: "trialing" | "active" | "past_due" | "expired" | "canceled" | "suspended";
          trial_ends_at: string | null;
          current_period_start: string | null;
          current_period_end: string | null;
          access_until: string;
          cancel_at_period_end: boolean;
          provider: string | null;
          provider_subscription_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          plan_id: string;
          status: "trialing" | "active" | "past_due" | "expired" | "canceled" | "suspended";
          trial_ends_at?: string | null;
          current_period_start?: string | null;
          current_period_end?: string | null;
          access_until: string;
          cancel_at_period_end?: boolean;
          provider?: string | null;
          provider_subscription_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          plan_id?: string;
          status?: "trialing" | "active" | "past_due" | "expired" | "canceled" | "suspended";
          trial_ends_at?: string | null;
          current_period_start?: string | null;
          current_period_end?: string | null;
          access_until?: string;
          cancel_at_period_end?: boolean;
          provider?: string | null;
          provider_subscription_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "subscriptions_plan_id_fkey"; columns: ["plan_id"]; isOneToOne: false; referencedRelation: "subscription_plans"; referencedColumns: ["id"] },
          { foreignKeyName: "subscriptions_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: true; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      suppliers: {
        Row: {
          id: string;
          tenant_id: string;
          name: string;
          contact_name: string | null;
          phone: string | null;
          email: string | null;
          notes: string | null;
          archived_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          name: string;
          contact_name?: string | null;
          phone?: string | null;
          email?: string | null;
          notes?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          name?: string;
          contact_name?: string | null;
          phone?: string | null;
          email?: string | null;
          notes?: string | null;
          archived_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "suppliers_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      tenant_counters: {
        Row: {
          tenant_id: string;
          key: string;
          value: number;
        };
        Insert: {
          tenant_id: string;
          key: string;
          value?: number;
        };
        Update: {
          tenant_id?: string;
          key?: string;
          value?: number;
        };
        Relationships: [
          { foreignKeyName: "tenant_counters_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      tenant_members: {
        Row: {
          tenant_id: string;
          user_id: string;
          role_id: string;
          status: "active" | "disabled";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          tenant_id: string;
          user_id: string;
          role_id: string;
          status?: "active" | "disabled";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          tenant_id?: string;
          user_id?: string;
          role_id?: string;
          status?: "active" | "disabled";
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "tenant_members_role_id_fkey"; columns: ["role_id"]; isOneToOne: false; referencedRelation: "roles"; referencedColumns: ["id"] },
          { foreignKeyName: "tenant_members_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      tenants: {
        Row: {
          id: string;
          name: string;
          slug: string;
          legal_name: string | null;
          tax_id: string | null;
          phone: string | null;
          email: string | null;
          address: string | null;
          city: string | null;
          province: string | null;
          country: string;
          currency: string;
          timezone: string;
          order_prefix: string;
          receipt_terms: string | null;
          is_demo: boolean;
          status: "active" | "suspended";
          suspended_reason: string | null;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          legal_name?: string | null;
          tax_id?: string | null;
          phone?: string | null;
          email?: string | null;
          address?: string | null;
          city?: string | null;
          province?: string | null;
          country?: string;
          currency?: string;
          timezone?: string;
          order_prefix?: string;
          receipt_terms?: string | null;
          is_demo?: boolean;
          status?: "active" | "suspended";
          suspended_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          slug?: string;
          legal_name?: string | null;
          tax_id?: string | null;
          phone?: string | null;
          email?: string | null;
          address?: string | null;
          city?: string | null;
          province?: string | null;
          country?: string;
          currency?: string;
          timezone?: string;
          order_prefix?: string;
          receipt_terms?: string | null;
          is_demo?: boolean;
          status?: "active" | "suspended";
          suspended_reason?: string | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
        ];
      };
      warranties: {
        Row: {
          id: string;
          tenant_id: string;
          repair_order_id: string;
          policy_id: string | null;
          service_type: string | null;
          starts_at: string;
          ends_at: string;
          conditions: string | null;
          status: "active" | "claimed" | "voided";
          voided_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          repair_order_id: string;
          policy_id?: string | null;
          service_type?: string | null;
          starts_at: string;
          ends_at: string;
          conditions?: string | null;
          status?: "active" | "claimed" | "voided";
          voided_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          repair_order_id?: string;
          policy_id?: string | null;
          service_type?: string | null;
          starts_at?: string;
          ends_at?: string;
          conditions?: string | null;
          status?: "active" | "claimed" | "voided";
          voided_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "warranties_policy_id_fkey"; columns: ["policy_id"]; isOneToOne: false; referencedRelation: "warranty_policies"; referencedColumns: ["id"] },
          { foreignKeyName: "warranties_repair_order_id_fkey"; columns: ["repair_order_id"]; isOneToOne: true; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "warranties_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      warranty_claims: {
        Row: {
          id: string;
          tenant_id: string;
          warranty_id: string;
          reported_at: string;
          description: string;
          status: "open" | "resolved" | "rejected";
          resolution: string | null;
          resolved_at: string | null;
          new_repair_order_id: string | null;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          warranty_id: string;
          reported_at?: string;
          description: string;
          status?: "open" | "resolved" | "rejected";
          resolution?: string | null;
          resolved_at?: string | null;
          new_repair_order_id?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          warranty_id?: string;
          reported_at?: string;
          description?: string;
          status?: "open" | "resolved" | "rejected";
          resolution?: string | null;
          resolved_at?: string | null;
          new_repair_order_id?: string | null;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [
          { foreignKeyName: "warranty_claims_new_repair_order_id_fkey"; columns: ["new_repair_order_id"]; isOneToOne: false; referencedRelation: "repair_orders"; referencedColumns: ["id"] },
          { foreignKeyName: "warranty_claims_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
          { foreignKeyName: "warranty_claims_warranty_id_fkey"; columns: ["warranty_id"]; isOneToOne: false; referencedRelation: "warranties"; referencedColumns: ["id"] },
        ];
      };
      warranty_policies: {
        Row: {
          id: string;
          tenant_id: string;
          name: string;
          service_type: string | null;
          days: number;
          conditions: string | null;
          is_default: boolean;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tenant_id: string;
          name: string;
          service_type?: string | null;
          days: number;
          conditions?: string | null;
          is_default?: boolean;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tenant_id?: string;
          name?: string;
          service_type?: string | null;
          days?: number;
          conditions?: string | null;
          is_default?: boolean;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "warranty_policies_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: false; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
      whatsapp_accounts: {
        Row: {
          tenant_id: string;
          phone_number_id: string;
          business_account_id: string | null;
          access_token_ciphertext: string;
          status: "pending" | "connected" | "error";
          display_phone: string | null;
          verified_name: string | null;
          last_error: string | null;
          last_checked_at: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          tenant_id: string;
          phone_number_id: string;
          business_account_id?: string | null;
          access_token_ciphertext: string;
          status?: "pending" | "connected" | "error";
          display_phone?: string | null;
          verified_name?: string | null;
          last_error?: string | null;
          last_checked_at?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          tenant_id?: string;
          phone_number_id?: string;
          business_account_id?: string | null;
          access_token_ciphertext?: string;
          status?: "pending" | "connected" | "error";
          display_phone?: string | null;
          verified_name?: string | null;
          last_error?: string | null;
          last_checked_at?: string | null;
          updated_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          { foreignKeyName: "whatsapp_accounts_tenant_id_fkey"; columns: ["tenant_id"]; isOneToOne: true; referencedRelation: "tenants"; referencedColumns: ["id"] },
        ];
      };
    };
    Views: {
      financial_transactions: {
        Row: {
          id: string | null;
          tenant_id: string | null;
          kind: string | null;
          category: string | null;
          scope: string | null;
          amount: number | null;
          occurred_at: string | null;
          method_id: string | null;
          cash_register_id: string | null;
          source_type: string | null;
          source_id: string | null;
          reference_id: string | null;
          customer_id: string | null;
          description: string | null;
          voided_at: string | null;
        };
        Relationships: [
        ];
      };
    };
    Functions: {
      accept_invitation: { Args: { p_token: string | null }; Returns: string };
      add_repair_part: { Args: { p_order: string | null; p_product: string | null; p_quantity: number | null; p_unit_price?: number | null; p_description?: string | null; p_unit_cost?: number | null }; Returns: string };
      adjust_stock: { Args: { p_product: string | null; p_quantity: number | null; p_note: string | null; p_unit_cost?: number | null }; Returns: string };
      automation_job_context: { Args: { p_job: string | null }; Returns: Json };
      cancel_automation_job: { Args: { p_job: string | null }; Returns: undefined };
      cancel_repair_order: { Args: { p_order: string | null; p_reason: string | null; p_restock?: boolean | null }; Returns: undefined };
      cash_register_expected: { Args: { p_register: string | null }; Returns: number };
      cash_register_movements: { Args: { p_register: string | null }; Returns: { id: string | null; kind: string | null; occurred_at: string | null; amount: number | null; description: string | null; repair_order_id: string | null; order_number: string | null; sale_id: string | null; sale_number: string | null; voided_at: string | null }[] };
      change_repair_status: { Args: { p_order: string | null; p_status: string | null; p_note?: string | null; p_allow_debt?: boolean | null }; Returns: undefined };
      claim_automation_jobs: { Args: { p_limit?: number | null; p_ids?: string[] | null }; Returns: Database["public"]["Tables"]["automation_jobs"]["Row"][] };
      close_cash_register: { Args: { p_register: string | null; p_counted: number | null; p_notes?: string | null }; Returns: undefined };
      complete_automation_job: { Args: { p_job: string | null; p_outcome: string | null; p_error?: string | null; p_provider_message_id?: string | null; p_to?: string | null; p_body?: string | null }; Returns: string };
      create_invitation: { Args: { p_tenant: string | null; p_email: string | null; p_role: string | null }; Returns: string };
      create_portal_link: { Args: { p_order: string | null; p_days?: number | null }; Returns: string };
      create_repair_order: { Args: { p_tenant: string | null; p_customer: string | null; p_device_id: string | null; p_device: Json | null; p_order: Json | null }; Returns: string };
      create_sale: { Args: { p_tenant: string | null; p_customer: string | null; p_items: Json | null; p_method: string | null; p_notes?: string | null; p_idempotency_key?: string | null }; Returns: string };
      create_tenant: { Args: { p_name: string | null; p_slug: string | null; p_phone?: string | null; p_city?: string | null; p_province?: string | null }; Returns: string };
      dashboard_summary: { Args: { p_tenant: string | null }; Returns: Json };
      delete_repair_order: { Args: { p_order: string | null; p_reason: string | null }; Returns: undefined };
      disconnect_whatsapp: { Args: { p_tenant: string | null }; Returns: undefined };
      enqueue_manual_message: { Args: { p_order: string | null; p_template: string | null }; Returns: string };
      enqueue_scheduled_automations: { Args: Record<PropertyKey, never>; Returns: number };
      finance_breakdown: { Args: { p_tenant: string | null; p_from: string | null; p_to: string | null }; Returns: Json };
      finance_series: { Args: { p_tenant: string | null; p_from: string | null; p_to: string | null; p_bucket?: string | null }; Returns: { bucket: string | null; revenue: number | null; materials: number | null; expenses: number | null; profit: number | null; collected: number | null }[] };
      finance_summary: { Args: { p_tenant: string | null; p_from: string | null; p_to: string | null }; Returns: Json };
      find_customer_duplicates: { Args: { p_tenant: string | null; p_name: string | null; p_phone: string | null; p_email?: string | null; p_exclude?: string | null }; Returns: { id: string | null; full_name: string | null; phone: string | null; email: string | null; reason: string | null; score: number | null }[] };
      get_invitation: { Args: { p_token: string | null }; Returns: { tenant_name: string | null; role_name: string | null; email: string | null; expires_at: string | null; accepted: boolean | null }[] };
      has_permission: { Args: { p_tenant: string | null; p_permission: string | null }; Returns: boolean };
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean };
      issue_portal_token: { Args: { p_order: string | null; p_days?: number | null }; Returns: string };
      log_event: { Args: { p_tenant: string | null; p_action: string | null; p_entity: string | null; p_entity_id?: string | null; p_metadata?: Json | null }; Returns: undefined };
      mark_notifications_read: { Args: { p_tenant: string | null; p_ids?: string[] | null }; Returns: number };
      member_rank: { Args: { p_tenant: string | null; p_user: string | null }; Returns: number };
      my_member_tenants: { Args: Record<PropertyKey, never>; Returns: string[] };
      my_tenants: { Args: { p_permission: string | null }; Returns: string[] };
      my_writable_tenants: { Args: { p_permission: string | null }; Returns: string[] };
      normalize_phone: { Args: { p_phone: string | null }; Returns: string };
      open_cash_register: { Args: { p_tenant: string | null; p_opening_amount: number | null }; Returns: string };
      payments_totals: { Args: { p_tenant: string | null; p_from: string | null; p_to: string | null }; Returns: { method_id: string | null; method_name: string | null; kind: string | null; amount: number | null; payments: number | null }[] };
      portal_order: { Args: { p_token: string | null }; Returns: Json };
      record_message_status: { Args: { p_provider_message_id: string | null; p_status: string | null; p_error?: string | null; p_at?: string | null }; Returns: boolean };
      register_payment: { Args: { p_order: string | null; p_amount: number | null; p_method: string | null; p_reference?: string | null; p_notes?: string | null; p_idempotency_key?: string | null }; Returns: string };
      register_purchase: { Args: { p_tenant: string | null; p_supplier: string | null; p_items: Json | null; p_purchased_at?: string | null; p_invoice_ref?: string | null; p_notes?: string | null; p_paid_method?: string | null }; Returns: string };
      remove_repair_part: { Args: { p_part: string | null; p_restock?: boolean | null }; Returns: undefined };
      repair_total: { Args: { o: Json | null }; Returns: number };
      repair_transition_allowed: { Args: { p_from: string | null; p_to: string | null }; Returns: boolean };
      retry_automation_job: { Args: { p_job: string | null }; Returns: undefined };
      revoke_portal_link: { Args: { p_link: string | null }; Returns: undefined };
      save_whatsapp_account: { Args: { p_tenant: string | null; p_phone_number_id: string | null; p_business_account_id: string | null; p_ciphertext: string | null }; Returns: undefined };
      search_customers: { Args: { p_tenant: string | null; p_query?: string | null; p_segment?: string | null; p_archived?: boolean | null; p_limit?: number | null; p_offset?: number | null }; Returns: { id: string | null; full_name: string | null; phone: string | null; email: string | null; segment: string | null; contact_preference: string | null; marketing_consent: boolean | null; tags: string[] | null; archived_at: string | null; created_at: string | null; repairs_count: number | null; last_repair_at: string | null; total_count: number | null }[] };
      search_repair_orders: { Args: { p_tenant: string | null; p_query?: string | null; p_status?: string | null; p_technician?: string | null; p_limit?: number | null; p_offset?: number | null }; Returns: { id: string | null; order_number: string | null; status: string | null; received_at: string | null; estimated_delivery_at: string | null; delivered_at: string | null; reported_issue: string | null; quoted_price: number | null; final_price: number | null; amount_paid: number | null; technician_id: string | null; customer_id: string | null; customer_name: string | null; customer_phone: string | null; device_brand: string | null; device_model: string | null; total_count: number | null }[] };
      search_text: { Args: { p: string | null }; Returns: string };
      set_default_warranty_policy: { Args: { p_policy: string | null }; Returns: undefined };
      set_repair_signature: { Args: { p_order: string | null; p_path: string | null }; Returns: undefined };
      set_whatsapp_status: { Args: { p_tenant: string | null; p_status: string | null; p_display_phone?: string | null; p_verified_name?: string | null; p_error?: string | null }; Returns: undefined };
      shares_tenant_with: { Args: { p_user: string | null }; Returns: boolean };
      template_variables: { Args: Record<PropertyKey, never>; Returns: string[] };
      tenant_access: { Args: { p_tenant: string | null }; Returns: string };
      void_expense: { Args: { p_expense: string | null; p_reason: string | null }; Returns: undefined };
      void_payment: { Args: { p_payment: string | null; p_reason: string | null }; Returns: undefined };
      void_purchase: { Args: { p_purchase: string | null; p_reason: string | null }; Returns: undefined };
      void_sale: { Args: { p_sale: string | null; p_reason: string | null }; Returns: undefined };
      whatsapp_connected: { Args: { p_tenant: string | null }; Returns: boolean };
      whatsapp_credentials: { Args: { p_tenant: string | null }; Returns: { phone_number_id: string | null; access_token_ciphertext: string | null; status: string | null }[] };
      whatsapp_number: { Args: { p_phone: string | null }; Returns: string };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};

type PublicSchema = Database["public"];
export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];
export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];
export type Views<T extends keyof PublicSchema["Views"]> = PublicSchema["Views"][T]["Row"];
export type FunctionReturns<T extends keyof PublicSchema["Functions"]> = PublicSchema["Functions"][T]["Returns"];
