// =============================================================================
// GENERATED FILE — do not edit by hand.
// Source of truth: supabase/migrations/*.sql. Regenerate with
//   KEEP_RUNNING=1 supabase/tests/run.sh && python3 supabase/tests/gen_types.py --write
// (or `supabase gen types typescript` against a project with the migrations).
// supabase/tests/run.sh fails if this file is out of date.
// =============================================================================

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13"
  }
  public: {
    Tables: {
      announcements: {
        Row: {
          audience: Database["public"]["Enums"]["content_audience"]
          body: string | null
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          is_pinned: boolean
          is_published: boolean
          published_at: string | null
          title: string
          updated_at: string
        }
        Insert: {
          audience?: Database["public"]["Enums"]["content_audience"]
          body?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_pinned?: boolean
          is_published?: boolean
          published_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          audience?: Database["public"]["Enums"]["content_audience"]
          body?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_pinned?: boolean
          is_published?: boolean
          published_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          actor_role: string | null
          changed_columns: string[] | null
          domain: Database["public"]["Enums"]["activity_domain"]
          id: number
          occurred_at: string
          record_id: string | null
          summary: string | null
          table_name: string
        }
        Insert: {
          action: string
          actor_id?: string | null
          actor_role?: string | null
          changed_columns?: string[] | null
          domain: Database["public"]["Enums"]["activity_domain"]
          id?: never
          occurred_at?: string
          record_id?: string | null
          summary?: string | null
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_role?: string | null
          changed_columns?: string[] | null
          domain?: Database["public"]["Enums"]["activity_domain"]
          id?: never
          occurred_at?: string
          record_id?: string | null
          summary?: string | null
          table_name?: string
        }
        Relationships: []
      }
      captcha_passes: {
        Row: {
          created_at: string
          expires_at: string
          form: string
          id: string
          subject_hash: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          expires_at: string
          form: string
          id?: string
          subject_hash: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string
          form?: string
          id?: string
          subject_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "captcha_passes_form_fkey"
            columns: ["form"]
            isOneToOne: false
            referencedRelation: "submission_limits"
            referencedColumns: ["form"]
          },
        ]
      }
      checkout_attempts: {
        Row: {
          attempted_at: string
          bucket: string
          id: number
        }
        Insert: {
          attempted_at?: string
          bucket: string
          id?: never
        }
        Update: {
          attempted_at?: string
          bucket?: string
          id?: never
        }
        Relationships: []
      }
      contact_submissions: {
        Row: {
          created_at: string
          email: string
          full_name: string
          handled_at: string | null
          handled_by: string | null
          id: string
          message: string
          phone: string | null
          staff_notes: string | null
          status: Database["public"]["Enums"]["contact_status"]
          subject: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          email: string
          full_name: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message: string
          phone?: string | null
          staff_notes?: string | null
          status?: Database["public"]["Enums"]["contact_status"]
          subject?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message?: string
          phone?: string | null
          staff_notes?: string | null
          status?: Database["public"]["Enums"]["contact_status"]
          subject?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      donations: {
        Row: {
          abandoned_at: string | null
          amount_cents: number
          created_at: string
          currency: string
          display_preference: Database["public"]["Enums"]["donor_display_preference"]
          donor_country: string | null
          donor_email: string | null
          donor_name: string | null
          donor_phone: string | null
          failed_at: string | null
          failure_reason: string | null
          fee_cents: number | null
          frequency: Database["public"]["Enums"]["donation_frequency"]
          id: string
          metadata: Json
          net_cents: number | null
          paid_at: string | null
          partner_id: string | null
          partnership_category_id: string | null
          project_id: string | null
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_payment_id: string | null
          provider_status: string | null
          receipt_number: string | null
          receive_updates: boolean
          refunded_amount_cents: number
          refunded_at: string | null
          status: Database["public"]["Enums"]["donation_status"]
          subscription_id: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          abandoned_at?: string | null
          amount_cents: number
          created_at?: string
          currency?: string
          display_preference?: Database["public"]["Enums"]["donor_display_preference"]
          donor_country?: string | null
          donor_email?: string | null
          donor_name?: string | null
          donor_phone?: string | null
          failed_at?: string | null
          failure_reason?: string | null
          fee_cents?: number | null
          frequency?: Database["public"]["Enums"]["donation_frequency"]
          id?: string
          metadata?: Json
          net_cents?: number | null
          paid_at?: string | null
          partner_id?: string | null
          partnership_category_id?: string | null
          project_id?: string | null
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_payment_id?: string | null
          provider_status?: string | null
          receipt_number?: string | null
          receive_updates?: boolean
          refunded_amount_cents?: number
          refunded_at?: string | null
          status?: Database["public"]["Enums"]["donation_status"]
          subscription_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          abandoned_at?: string | null
          amount_cents?: number
          created_at?: string
          currency?: string
          display_preference?: Database["public"]["Enums"]["donor_display_preference"]
          donor_country?: string | null
          donor_email?: string | null
          donor_name?: string | null
          donor_phone?: string | null
          failed_at?: string | null
          failure_reason?: string | null
          fee_cents?: number | null
          frequency?: Database["public"]["Enums"]["donation_frequency"]
          id?: string
          metadata?: Json
          net_cents?: number | null
          paid_at?: string | null
          partner_id?: string | null
          partnership_category_id?: string | null
          project_id?: string | null
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_payment_id?: string | null
          provider_status?: string | null
          receipt_number?: string | null
          receive_updates?: boolean
          refunded_amount_cents?: number
          refunded_at?: string | null
          status?: Database["public"]["Enums"]["donation_status"]
          subscription_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "donations_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "donations_partnership_category_id_fkey"
            columns: ["partnership_category_id"]
            isOneToOne: false
            referencedRelation: "partnership_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "donations_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "donations_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      email_list_tokens: {
        Row: {
          created_at: string
          partner_id: string | null
          token: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          partner_id?: string | null
          token?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          partner_id?: string | null
          token?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "email_list_tokens_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: true
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
        ]
      }
      email_outbox: {
        Row: {
          attempts: number
          created_at: string
          dedupe_key: string | null
          id: string
          last_error: string | null
          locked_at: string | null
          max_attempts: number
          payload: Json
          provider_message_id: string | null
          recipient_email: string
          recipient_name: string | null
          related_id: string | null
          related_table: string | null
          scheduled_at: string
          sent_at: string | null
          status: Database["public"]["Enums"]["email_status"]
          template_key: string
          updated_at: string
        }
        Insert: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          id?: string
          last_error?: string | null
          locked_at?: string | null
          max_attempts?: number
          payload?: Json
          provider_message_id?: string | null
          recipient_email: string
          recipient_name?: string | null
          related_id?: string | null
          related_table?: string | null
          scheduled_at?: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["email_status"]
          template_key: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          created_at?: string
          dedupe_key?: string | null
          id?: string
          last_error?: string | null
          locked_at?: string | null
          max_attempts?: number
          payload?: Json
          provider_message_id?: string | null
          recipient_email?: string
          recipient_name?: string | null
          related_id?: string | null
          related_table?: string | null
          scheduled_at?: string
          sent_at?: string | null
          status?: Database["public"]["Enums"]["email_status"]
          template_key?: string
          updated_at?: string
        }
        Relationships: []
      }
      event_change_notices: {
        Row: {
          change: string
          created_at: string
          created_by: string | null
          date_changed: boolean
          event_id: string
          id: string
          recipients: number
          venue_changed: boolean
        }
        Insert: {
          change: string
          created_at?: string
          created_by?: string | null
          date_changed?: boolean
          event_id: string
          id?: string
          recipients?: number
          venue_changed?: boolean
        }
        Update: {
          change?: string
          created_at?: string
          created_by?: string | null
          date_changed?: boolean
          event_id?: string
          id?: string
          recipients?: number
          venue_changed?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "event_change_notices_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      event_registrations: {
        Row: {
          attendees_count: number
          cancelled_at: string | null
          created_at: string
          email: string
          event_id: string
          full_name: string
          id: string
          notes: string | null
          phone: string | null
          status: Database["public"]["Enums"]["registration_status"]
          updated_at: string
          user_id: string | null
        }
        Insert: {
          attendees_count?: number
          cancelled_at?: string | null
          created_at?: string
          email: string
          event_id: string
          full_name: string
          id?: string
          notes?: string | null
          phone?: string | null
          status?: Database["public"]["Enums"]["registration_status"]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          attendees_count?: number
          cancelled_at?: string | null
          created_at?: string
          email?: string
          event_id?: string
          full_name?: string
          id?: string
          notes?: string | null
          phone?: string | null
          status?: Database["public"]["Enums"]["registration_status"]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_registrations_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "events"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          address: string | null
          capacity: number | null
          city: string | null
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          country: string | null
          created_at: string
          created_by: string | null
          description: string | null
          ends_at: string | null
          event_type: Database["public"]["Enums"]["event_type"]
          id: string
          is_featured: boolean
          is_online: boolean
          is_placeholder: boolean
          online_url: string | null
          poster_url: string | null
          registration_enabled: boolean
          registration_url: string | null
          slug: string
          starts_at: string
          status: Database["public"]["Enums"]["event_status"]
          summary: string | null
          timezone: string
          title: string
          updated_at: string
          venue_name: string | null
        }
        Insert: {
          address?: string | null
          capacity?: number | null
          city?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          event_type?: Database["public"]["Enums"]["event_type"]
          id?: string
          is_featured?: boolean
          is_online?: boolean
          is_placeholder?: boolean
          online_url?: string | null
          poster_url?: string | null
          registration_enabled?: boolean
          registration_url?: string | null
          slug: string
          starts_at: string
          status?: Database["public"]["Enums"]["event_status"]
          summary?: string | null
          timezone?: string
          title: string
          updated_at?: string
          venue_name?: string | null
        }
        Update: {
          address?: string | null
          capacity?: number | null
          city?: string | null
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          ends_at?: string | null
          event_type?: Database["public"]["Enums"]["event_type"]
          id?: string
          is_featured?: boolean
          is_online?: boolean
          is_placeholder?: boolean
          online_url?: string | null
          poster_url?: string | null
          registration_enabled?: boolean
          registration_url?: string | null
          slug?: string
          starts_at?: string
          status?: Database["public"]["Enums"]["event_status"]
          summary?: string | null
          timezone?: string
          title?: string
          updated_at?: string
          venue_name?: string | null
        }
        Relationships: []
      }
      giving_options: {
        Row: {
          amount_cents: number
          created_at: string
          currency: string
          frequency: Database["public"]["Enums"]["donation_frequency"] | null
          id: string
          is_active: boolean
          is_default: boolean
          label: string | null
          sort_order: number
          updated_at: string
        }
        Insert: {
          amount_cents: number
          created_at?: string
          currency?: string
          frequency?: Database["public"]["Enums"]["donation_frequency"] | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          label?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          currency?: string
          frequency?: Database["public"]["Enums"]["donation_frequency"] | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          label?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      member_resources: {
        Row: {
          audience: Database["public"]["Enums"]["content_audience"]
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          is_published: boolean
          resource_type: Database["public"]["Enums"]["resource_type"]
          sort_order: number
          storage_path: string | null
          title: string
          updated_at: string
          url: string | null
        }
        Insert: {
          audience?: Database["public"]["Enums"]["content_audience"]
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_published?: boolean
          resource_type?: Database["public"]["Enums"]["resource_type"]
          sort_order?: number
          storage_path?: string | null
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          audience?: Database["public"]["Enums"]["content_audience"]
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          is_published?: boolean
          resource_type?: Database["public"]["Enums"]["resource_type"]
          sort_order?: number
          storage_path?: string | null
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      ministry_updates: {
        Row: {
          audiences: string[]
          body: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          cursor_email: string
          id: string
          queued_count: number
          recipient_count: number
          status: string
          subject: string
        }
        Insert: {
          audiences: string[]
          body: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          cursor_email?: string
          id?: string
          queued_count?: number
          recipient_count: number
          status?: string
          subject: string
        }
        Update: {
          audiences?: string[]
          body?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          cursor_email?: string
          id?: string
          queued_count?: number
          recipient_count?: number
          status?: string
          subject?: string
        }
        Relationships: []
      }
      newsletter_confirmations: {
        Row: {
          created_at: string
          expires_at: string
          subscriber_id: string
          token_hash: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          expires_at: string
          subscriber_id: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          expires_at?: string
          subscriber_id?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "newsletter_confirmations_subscriber_id_fkey"
            columns: ["subscriber_id"]
            isOneToOne: true
            referencedRelation: "newsletter_subscribers"
            referencedColumns: ["id"]
          },
        ]
      }
      newsletter_subscribers: {
        Row: {
          confirmed_at: string | null
          consent_at: string
          created_at: string
          email: string
          full_name: string | null
          id: string
          source: string
          status: Database["public"]["Enums"]["newsletter_status"]
          unsubscribe_token: string
          unsubscribed_at: string | null
          updated_at: string
          user_id: string | null
        }
        Insert: {
          confirmed_at?: string | null
          consent_at?: string
          created_at?: string
          email: string
          full_name?: string | null
          id?: string
          source?: string
          status?: Database["public"]["Enums"]["newsletter_status"]
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          confirmed_at?: string | null
          consent_at?: string
          created_at?: string
          email?: string
          full_name?: string | null
          id?: string
          source?: string
          status?: Database["public"]["Enums"]["newsletter_status"]
          unsubscribe_token?: string
          unsubscribed_at?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      partners: {
        Row: {
          country: string | null
          created_at: string
          display_preference: Database["public"]["Enums"]["donor_display_preference"]
          email: string
          full_name: string
          id: string
          partnership_category_id: string | null
          phone: string | null
          receive_updates: boolean
          started_at: string
          status: Database["public"]["Enums"]["partner_status"]
          updated_at: string
          user_id: string | null
        }
        Insert: {
          country?: string | null
          created_at?: string
          display_preference?: Database["public"]["Enums"]["donor_display_preference"]
          email: string
          full_name: string
          id?: string
          partnership_category_id?: string | null
          phone?: string | null
          receive_updates?: boolean
          started_at?: string
          status?: Database["public"]["Enums"]["partner_status"]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          country?: string | null
          created_at?: string
          display_preference?: Database["public"]["Enums"]["donor_display_preference"]
          email?: string
          full_name?: string
          id?: string
          partnership_category_id?: string | null
          phone?: string | null
          receive_updates?: boolean
          started_at?: string
          status?: Database["public"]["Enums"]["partner_status"]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partners_partnership_category_id_fkey"
            columns: ["partnership_category_id"]
            isOneToOne: false
            referencedRelation: "partnership_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      partnership_categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          slug: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      partnership_offers: {
        Row: {
          created_at: string
          email: string
          full_name: string
          handled_at: string | null
          handled_by: string | null
          id: string
          message: string
          offer_type: Database["public"]["Enums"]["partnership_offer_type"]
          organisation: string | null
          partnership_category_id: string | null
          phone: string | null
          receive_updates: boolean
          status: Database["public"]["Enums"]["offer_status"]
          updated_at: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          email: string
          full_name: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message: string
          offer_type: Database["public"]["Enums"]["partnership_offer_type"]
          organisation?: string | null
          partnership_category_id?: string | null
          phone?: string | null
          receive_updates?: boolean
          status?: Database["public"]["Enums"]["offer_status"]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          message?: string
          offer_type?: Database["public"]["Enums"]["partnership_offer_type"]
          organisation?: string | null
          partnership_category_id?: string | null
          phone?: string | null
          receive_updates?: boolean
          status?: Database["public"]["Enums"]["offer_status"]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partnership_offers_partnership_category_id_fkey"
            columns: ["partnership_category_id"]
            isOneToOne: false
            referencedRelation: "partnership_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_event_secrets: {
        Row: {
          created_at: string
          fields: Json
          payment_event_id: string
        }
        Insert: {
          created_at?: string
          fields?: Json
          payment_event_id: string
        }
        Update: {
          created_at?: string
          fields?: Json
          payment_event_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_event_secrets_payment_event_id_fkey"
            columns: ["payment_event_id"]
            isOneToOne: true
            referencedRelation: "payment_events"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_events: {
        Row: {
          attention_notified_at: string | null
          donation_id: string | null
          event_id: string
          event_type: string | null
          handled_at: string | null
          handled_by: string | null
          handled_note: string | null
          id: string
          payload: Json
          processed_at: string | null
          processing_error: string | null
          provider: Database["public"]["Enums"]["payment_provider"]
          received_at: string
          signature_verified: boolean
          subscription_id: string | null
        }
        Insert: {
          attention_notified_at?: string | null
          donation_id?: string | null
          event_id: string
          event_type?: string | null
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          payload?: Json
          processed_at?: string | null
          processing_error?: string | null
          provider: Database["public"]["Enums"]["payment_provider"]
          received_at?: string
          signature_verified?: boolean
          subscription_id?: string | null
        }
        Update: {
          attention_notified_at?: string | null
          donation_id?: string | null
          event_id?: string
          event_type?: string | null
          handled_at?: string | null
          handled_by?: string | null
          handled_note?: string | null
          id?: string
          payload?: Json
          processed_at?: string | null
          processing_error?: string | null
          provider?: Database["public"]["Enums"]["payment_provider"]
          received_at?: string
          signature_verified?: boolean
          subscription_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_events_donation_id_fkey"
            columns: ["donation_id"]
            isOneToOne: false
            referencedRelation: "donations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payment_events_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: false
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      prayer_request_notes: {
        Row: {
          author_id: string | null
          created_at: string
          id: string
          note: string
          prayer_request_id: string
        }
        Insert: {
          author_id?: string | null
          created_at?: string
          id?: string
          note: string
          prayer_request_id: string
        }
        Update: {
          author_id?: string | null
          created_at?: string
          id?: string
          note?: string
          prayer_request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prayer_request_notes_prayer_request_id_fkey"
            columns: ["prayer_request_id"]
            isOneToOne: false
            referencedRelation: "prayer_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      prayer_requests: {
        Row: {
          assigned_to: string | null
          category: Database["public"]["Enums"]["prayer_category"]
          created_at: string
          email: string | null
          follow_up_permitted: boolean
          id: string
          is_confidential: boolean
          name: string | null
          privacy_consent: boolean
          request: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["prayer_status"]
          updated_at: string
          user_id: string | null
        }
        Insert: {
          assigned_to?: string | null
          category?: Database["public"]["Enums"]["prayer_category"]
          created_at?: string
          email?: string | null
          follow_up_permitted?: boolean
          id?: string
          is_confidential?: boolean
          name?: string | null
          privacy_consent?: boolean
          request: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["prayer_status"]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          category?: Database["public"]["Enums"]["prayer_category"]
          created_at?: string
          email?: string | null
          follow_up_permitted?: boolean
          id?: string
          is_confidential?: boolean
          name?: string | null
          privacy_consent?: boolean
          request?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["prayer_status"]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          avatar_url: string | null
          country: string | null
          created_at: string
          deletion_reason: string | null
          deletion_requested_at: string | null
          email: string | null
          first_name: string | null
          id: string
          last_name: string | null
          phone: string | null
          pref_event_updates: boolean
          pref_ministry_updates: boolean
          pref_partner_updates: boolean
          privacy_consent_at: string | null
          privacy_policy_version: string | null
          updated_at: string
          welcomed_at: string | null
        }
        Insert: {
          avatar_url?: string | null
          country?: string | null
          created_at?: string
          deletion_reason?: string | null
          deletion_requested_at?: string | null
          email?: string | null
          first_name?: string | null
          id: string
          last_name?: string | null
          phone?: string | null
          pref_event_updates?: boolean
          pref_ministry_updates?: boolean
          pref_partner_updates?: boolean
          privacy_consent_at?: string | null
          privacy_policy_version?: string | null
          updated_at?: string
          welcomed_at?: string | null
        }
        Update: {
          avatar_url?: string | null
          country?: string | null
          created_at?: string
          deletion_reason?: string | null
          deletion_requested_at?: string | null
          email?: string | null
          first_name?: string | null
          id?: string
          last_name?: string | null
          phone?: string | null
          pref_event_updates?: boolean
          pref_ministry_updates?: boolean
          pref_partner_updates?: boolean
          privacy_consent_at?: string | null
          privacy_policy_version?: string | null
          updated_at?: string
          welcomed_at?: string | null
        }
        Relationships: []
      }
      projects: {
        Row: {
          created_at: string
          currency: string
          description: string | null
          goal_amount_cents: number | null
          id: string
          image_url: string | null
          is_active: boolean
          is_placeholder: boolean
          name: string
          slug: string
          sort_order: number
          summary: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          currency?: string
          description?: string | null
          goal_amount_cents?: number | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_placeholder?: boolean
          name: string
          slug: string
          sort_order?: number
          summary?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          description?: string | null
          goal_amount_cents?: number | null
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_placeholder?: boolean
          name?: string
          slug?: string
          sort_order?: number
          summary?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      refund_requests: {
        Row: {
          amount_cents: number | null
          created_at: string
          donation_id: string
          id: string
          processed_at: string | null
          provider_refund_id: string | null
          reason: string
          requested_by: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["refund_status"]
          updated_at: string
        }
        Insert: {
          amount_cents?: number | null
          created_at?: string
          donation_id: string
          id?: string
          processed_at?: string | null
          provider_refund_id?: string | null
          reason: string
          requested_by?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["refund_status"]
          updated_at?: string
        }
        Update: {
          amount_cents?: number | null
          created_at?: string
          donation_id?: string
          id?: string
          processed_at?: string | null
          provider_refund_id?: string | null
          reason?: string
          requested_by?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["refund_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_requests_donation_id_fkey"
            columns: ["donation_id"]
            isOneToOne: false
            referencedRelation: "donations"
            referencedColumns: ["id"]
          },
        ]
      }
      site_content: {
        Row: {
          created_at: string
          description: string | null
          is_placeholder: boolean
          key: string
          updated_at: string
          updated_by: string | null
          value: Json
        }
        Insert: {
          created_at?: string
          description?: string | null
          is_placeholder?: boolean
          key: string
          updated_at?: string
          updated_by?: string | null
          value?: Json
        }
        Update: {
          created_at?: string
          description?: string | null
          is_placeholder?: boolean
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: Json
        }
        Relationships: []
      }
      staff_invitations: {
        Row: {
          accepted_at: string | null
          created_at: string
          email: string
          id: string
          invited_by: string | null
          last_sent_at: string
          role: Database["public"]["Enums"]["app_role"] | null
          send_count: number
          user_id: string | null
        }
        Insert: {
          accepted_at?: string | null
          created_at?: string
          email: string
          id?: string
          invited_by?: string | null
          last_sent_at?: string
          role?: Database["public"]["Enums"]["app_role"] | null
          send_count?: number
          user_id?: string | null
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          email?: string
          id?: string
          invited_by?: string | null
          last_sent_at?: string
          role?: Database["public"]["Enums"]["app_role"] | null
          send_count?: number
          user_id?: string | null
        }
        Relationships: []
      }
      submission_limits: {
        Row: {
          form: string
          guest_hold_capacity_percent: number | null
          guest_hold_min_places: number | null
          guest_open_events_max: number | null
          overall_max: number | null
          overall_window: string | null
          per_event_max: number | null
          per_event_window: string | null
          per_sender_max: number | null
          per_sender_window: string | null
          require_captcha: boolean
          updated_at: string
        }
        Insert: {
          form: string
          guest_hold_capacity_percent?: number | null
          guest_hold_min_places?: number | null
          guest_open_events_max?: number | null
          overall_max?: number | null
          overall_window?: string | null
          per_event_max?: number | null
          per_event_window?: string | null
          per_sender_max?: number | null
          per_sender_window?: string | null
          require_captcha?: boolean
          updated_at?: string
        }
        Update: {
          form?: string
          guest_hold_capacity_percent?: number | null
          guest_hold_min_places?: number | null
          guest_open_events_max?: number | null
          overall_max?: number | null
          overall_window?: string | null
          per_event_max?: number | null
          per_event_window?: string | null
          per_sender_max?: number | null
          per_sender_window?: string | null
          require_captcha?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      subscription_provider_tokens: {
        Row: {
          created_at: string
          provider: Database["public"]["Enums"]["payment_provider"]
          subscription_id: string
          token: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          provider: Database["public"]["Enums"]["payment_provider"]
          subscription_id: string
          token: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          provider?: Database["public"]["Enums"]["payment_provider"]
          subscription_id?: string
          token?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscription_provider_tokens_subscription_id_fkey"
            columns: ["subscription_id"]
            isOneToOne: true
            referencedRelation: "subscriptions"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          abandoned_at: string | null
          amount_cents: number
          cancel_requested_at: string | null
          cancellation_reason: string | null
          cancelled_at: string | null
          created_at: string
          currency: string
          donor_email: string | null
          donor_name: string | null
          failure_count: number
          frequency: Database["public"]["Enums"]["donation_frequency"]
          id: string
          last_payment_at: string | null
          metadata: Json
          next_billing_date: string | null
          partner_id: string | null
          partnership_category_id: string | null
          project_id: string | null
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_subscription_id: string | null
          started_at: string | null
          status: Database["public"]["Enums"]["subscription_status"]
          updated_at: string
          user_id: string | null
        }
        Insert: {
          abandoned_at?: string | null
          amount_cents: number
          cancel_requested_at?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          created_at?: string
          currency?: string
          donor_email?: string | null
          donor_name?: string | null
          failure_count?: number
          frequency: Database["public"]["Enums"]["donation_frequency"]
          id?: string
          last_payment_at?: string | null
          metadata?: Json
          next_billing_date?: string | null
          partner_id?: string | null
          partnership_category_id?: string | null
          project_id?: string | null
          provider: Database["public"]["Enums"]["payment_provider"]
          provider_subscription_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          abandoned_at?: string | null
          amount_cents?: number
          cancel_requested_at?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          created_at?: string
          currency?: string
          donor_email?: string | null
          donor_name?: string | null
          failure_count?: number
          frequency?: Database["public"]["Enums"]["donation_frequency"]
          id?: string
          last_payment_at?: string | null
          metadata?: Json
          next_billing_date?: string | null
          partner_id?: string | null
          partnership_category_id?: string | null
          project_id?: string | null
          provider?: Database["public"]["Enums"]["payment_provider"]
          provider_subscription_id?: string | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_partnership_category_id_fkey"
            columns: ["partnership_category_id"]
            isOneToOne: false
            referencedRelation: "partnership_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_project_id_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      testimonies: {
        Row: {
          body: string
          consent_to_publish: boolean
          created_at: string
          email: string | null
          id: string
          image_path: string | null
          is_featured: boolean
          name_display: Database["public"]["Enums"]["name_display_preference"]
          published_at: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["testimony_status"]
          submitter_name: string
          title: string | null
          updated_at: string
          user_id: string | null
          video_url: string | null
        }
        Insert: {
          body: string
          consent_to_publish?: boolean
          created_at?: string
          email?: string | null
          id?: string
          image_path?: string | null
          is_featured?: boolean
          name_display?: Database["public"]["Enums"]["name_display_preference"]
          published_at?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["testimony_status"]
          submitter_name: string
          title?: string | null
          updated_at?: string
          user_id?: string | null
          video_url?: string | null
        }
        Update: {
          body?: string
          consent_to_publish?: boolean
          created_at?: string
          email?: string | null
          id?: string
          image_path?: string | null
          is_featured?: boolean
          name_display?: Database["public"]["Enums"]["name_display_preference"]
          published_at?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["testimony_status"]
          submitter_name?: string
          title?: string | null
          updated_at?: string
          user_id?: string | null
          video_url?: string | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          granted_by: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          granted_by?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          granted_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      video_categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          show_on_home: boolean
          slug: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          show_on_home?: boolean
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          show_on_home?: boolean
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      video_favourites: {
        Row: {
          created_at: string
          user_id: string
          video_id: string
        }
        Insert: {
          created_at?: string
          user_id?: string
          video_id: string
        }
        Update: {
          created_at?: string
          user_id?: string
          video_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "video_favourites_video_id_fkey"
            columns: ["video_id"]
            isOneToOne: false
            referencedRelation: "videos"
            referencedColumns: ["id"]
          },
        ]
      }
      videos: {
        Row: {
          category_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          duration_seconds: number | null
          id: string
          is_featured: boolean
          is_placeholder: boolean
          is_published: boolean
          published_at: string | null
          recorded_on: string | null
          search: unknown | null
          slug: string
          speaker: string | null
          summary: string | null
          thumbnail_url: string | null
          title: string
          updated_at: string
          youtube_url: string | null
          youtube_video_id: string | null
        }
        Insert: {
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          duration_seconds?: number | null
          id?: string
          is_featured?: boolean
          is_placeholder?: boolean
          is_published?: boolean
          published_at?: string | null
          recorded_on?: string | null
          search?: never
          slug: string
          speaker?: string | null
          summary?: string | null
          thumbnail_url?: string | null
          title: string
          updated_at?: string
          youtube_url?: string | null
          youtube_video_id?: string | null
        }
        Update: {
          category_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          duration_seconds?: number | null
          id?: string
          is_featured?: boolean
          is_placeholder?: boolean
          is_published?: boolean
          published_at?: string | null
          recorded_on?: string | null
          search?: never
          slug?: string
          speaker?: string | null
          summary?: string | null
          thumbnail_url?: string | null
          title?: string
          updated_at?: string
          youtube_url?: string | null
          youtube_video_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "videos_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "video_categories"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      public_testimonies: {
        Row: {
          body: string | null
          display_name: string | null
          id: string | null
          image_path: string | null
          is_featured: boolean | null
          published_at: string | null
          title: string | null
          video_url: string | null
        }
        Insert: {
          body?: string | null
          id?: string | null
          is_featured?: boolean | null
          published_at?: string | null
          title?: string | null
          video_url?: string | null
        }
        Update: {
          body?: string | null
          id?: string | null
          is_featured?: boolean | null
          published_at?: string | null
          title?: string | null
          video_url?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_donation_totals: {
        Args: {
          p_category?: string
          p_date_from?: string
          p_date_to?: string
          p_frequency?: Database["public"]["Enums"]["donation_frequency"]
          p_partner_id?: string
          p_project_id?: string
          p_provider?: Database["public"]["Enums"]["payment_provider"]
          p_search?: string
          p_status?: string
        }
        Returns: {
          currency: string
          matching_count: number
          received_count: number
          received_gross_cents: number
          received_net_cents: number
          refunded_cents: number
        }[]
      }
      admin_subscription_totals: {
        Args: {
          p_category?: string
          p_created_from?: string
          p_created_to?: string
          p_frequency?: Database["public"]["Enums"]["donation_frequency"]
          p_search?: string
          p_status?: string
        }
        Returns: {
          active_annual_cents: number
          active_annual_count: number
          active_monthly_cents: number
          active_monthly_count: number
          currency: string
          matching_count: number
        }[]
      }
      can_access_domain: {
        Args: {
          _domain: Database["public"]["Enums"]["activity_domain"]
        }
        Returns: boolean
      }
      can_manage_content: {
        Args: never
        Returns: boolean
      }
      can_manage_events: {
        Args: never
        Returns: boolean
      }
      can_manage_finance: {
        Args: never
        Returns: boolean
      }
      can_manage_media: {
        Args: never
        Returns: boolean
      }
      can_manage_members: {
        Args: never
        Returns: boolean
      }
      can_manage_partnership_offers: {
        Args: never
        Returns: boolean
      }
      can_manage_prayer: {
        Args: never
        Returns: boolean
      }
      can_see_audience: {
        Args: {
          _audience: Database["public"]["Enums"]["content_audience"]
        }
        Returns: boolean
      }
      can_send_updates: {
        Args: never
        Returns: boolean
      }
      can_view_confidential_prayer: {
        Args: never
        Returns: boolean
      }
      can_view_prayer_request: {
        Args: {
          _is_confidential: boolean
        }
        Returns: boolean
      }
      cancel_account_deletion: {
        Args: never
        Returns: undefined
      }
      captcha_subject: {
        Args: {
          _body: string
          _email: string
          _event_id: string
          _form: string
        }
        Returns: string
      }
      claim_email_batch: {
        Args: {
          batch_size?: number
        }
        Returns: {
          attempts: number
          created_at: string
          dedupe_key: string | null
          id: string
          last_error: string | null
          locked_at: string | null
          max_attempts: number
          payload: Json
          provider_message_id: string | null
          recipient_email: string
          recipient_name: string | null
          related_id: string | null
          related_table: string | null
          scheduled_at: string
          sent_at: string | null
          status: Database["public"]["Enums"]["email_status"]
          template_key: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "email_outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      confirm_newsletter: {
        Args: {
          token: string
        }
        Returns: string
      }
      count_ministry_update_recipients: {
        Args: {
          audiences: string[]
        }
        Returns: number
      }
      current_user_email: {
        Args: never
        Returns: string
      }
      current_user_verified_email: {
        Args: never
        Returns: string
      }
      email_list_still_wanted: {
        Args: {
          list: string
          token: string
        }
        Returns: boolean
      }
      enqueue_email: {
        Args: {
          dedupe_key?: string
          payload?: Json
          recipient_email: string
          recipient_name?: string
          related_id?: string
          related_table?: string
          scheduled_at?: string
          template_key: string
        }
        Returns: string
      }
      event_registration_resolve_conflict: {
        Args: {
          target_email: string
          target_event_id: string
        }
        Returns: string
      }
      event_registration_slot: {
        Args: {
          exclude_registration_id?: string
          requested: number
          target_event_id: string
        }
        Returns: Database["public"]["Enums"]["registration_status"]
      }
      expire_abandoned_gifts: {
        Args: {
          p_limit?: number
          p_older_than?: string
        }
        Returns: Json
      }
      get_admin_overview: {
        Args: {
          since?: string
        }
        Returns: {
          members_pending_deletion: number
          new_contact_submissions: number
          new_event_registrations: number
          new_members: number
          new_prayer_requests: number
          newsletter_subscribers: number
          pending_testimonies: number
          published_videos: number
          total_members: number
          upcoming_events: number
        }[]
      }
      get_contributions_by_category: {
        Args: {
          period_end?: string
          period_start?: string
        }
        Returns: {
          category_name: string
          currency: string
          donation_count: number
          partnership_category_id: string
          total_cents: number
        }[]
      }
      get_event_registration_counts: {
        Args: {
          target_event_id: string
        }
        Returns: {
          capacity: number
          registered_attendees: number
          waitlisted_attendees: number
        }[]
      }
      get_finance_summary: {
        Args: {
          period_end?: string
          period_start?: string
        }
        Returns: {
          active_subscriptions: number
          annual_recurring_cents: number
          currency: string
          monthly_recurring_cents: number
          once_off_received_cents: number
          paid_donation_count: number
          recurring_received_cents: number
          refunded_cents: number
          total_received_cents: number
        }[]
      }
      get_ministry_update_delivery: {
        Args: {
          update_ids: string[]
        }
        Returns: {
          failed: number
          not_sent: number
          sent: number
          update_id: string
          waiting: number
        }[]
      }
      get_my_roles: {
        Args: never
        Returns: Database["public"]["Enums"]["app_role"][]
      }
      get_partner_stats: {
        Args: never
        Returns: {
          active_partners: number
          active_subscriptions: number
          new_partners_30d: number
          new_partnership_offers: number
          open_refund_requests: number
          past_due_subscriptions: number
          pending_cancellations: number
          total_partners: number
        }[]
      }
      get_related_videos: {
        Args: {
          result_limit?: number
          target_video_id: string
        }
        Returns: {
          category_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          duration_seconds: number | null
          id: string
          is_featured: boolean
          is_placeholder: boolean
          is_published: boolean
          published_at: string | null
          recorded_on: string | null
          search: unknown | null
          slug: string
          speaker: string | null
          summary: string | null
          thumbnail_url: string | null
          title: string
          updated_at: string
          youtube_url: string | null
          youtube_video_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "videos"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      has_any_role: {
        Args: {
          _roles: Database["public"]["Enums"]["app_role"][]
          _user_id: string
        }
        Returns: boolean
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_active_partner: {
        Args: never
        Returns: boolean
      }
      is_client_role: {
        Args: never
        Returns: boolean
      }
      is_public_testimony_image: {
        Args: {
          object_name: string
        }
        Returns: boolean
      }
      is_script_url: {
        Args: {
          s: string
        }
        Returns: boolean
      }
      is_service_role: {
        Args: never
        Returns: boolean
      }
      is_staff: {
        Args: never
        Returns: boolean
      }
      is_super_admin: {
        Args: never
        Returns: boolean
      }
      is_valid_email: {
        Args: {
          value: string
        }
        Returns: boolean
      }
      is_valid_https_url: {
        Args: {
          value: string
        }
        Returns: boolean
      }
      is_valid_phone: {
        Args: {
          value: string
        }
        Returns: boolean
      }
      is_valid_slug: {
        Args: {
          value: string
        }
        Returns: boolean
      }
      issue_captcha_pass: {
        Args: {
          body?: string
          email?: string
          event_id?: string
          form: string
        }
        Returns: undefined
      }
      link_guest_gifts: {
        Args: {
          p_user_id: string
        }
        Returns: Json
      }
      mark_email_failed: {
        Args: {
          email_id: string
          error_message: string
        }
        Returns: undefined
      }
      mark_email_sent: {
        Args: {
          email_id: string
          provider_message_id?: string
        }
        Returns: undefined
      }
      meta_bool: {
        Args: {
          key: string
          meta: Json
        }
        Returns: boolean
      }
      meta_text: {
        Args: {
          key: string
          max_len: number
          meta: Json
        }
        Returns: string
      }
      ministry_update_check_audiences: {
        Args: {
          target_audiences: string[]
        }
        Returns: undefined
      }
      ministry_update_recipients: {
        Args: {
          target_audiences: string[]
        }
        Returns: {
          email: string
          full_name: string
          list: string
          newsletter_token: string
          partner_id: string
          user_id: string
        }[]
      }
      newsletter_issue_confirmation: {
        Args: {
          target_subscriber_id: string
        }
        Returns: undefined
      }
      newsletter_token_hash: {
        Args: {
          token: string
        }
        Returns: string
      }
      next_receipt_number: {
        Args: never
        Returns: string
      }
      purge_email_outbox: {
        Args: {
          max_rows?: number
          retention_days?: number
        }
        Returns: number
      }
      purge_unconfirmed_newsletter: {
        Args: {
          max_age_days?: number
        }
        Returns: number
      }
      queue_ministry_update_batch: {
        Args: {
          batch_size?: number
          target_update_id: string
        }
        Returns: number
      }
      queue_ministry_update_batches: {
        Args: {
          batch_size?: number
          max_batches?: number
        }
        Returns: number
      }
      queue_payment_attention_alerts: {
        Args: {
          p_give_up_after?: string
          p_limit?: number
        }
        Returns: Json
      }
      record_staff_invitation: {
        Args: {
          p_actor: string
          p_email: string
          p_role?: Database["public"]["Enums"]["app_role"]
          p_user_id: string
        }
        Returns: {
          accepted_at: string | null
          created_at: string
          email: string
          id: string
          invited_by: string | null
          last_sent_at: string
          role: Database["public"]["Enums"]["app_role"] | null
          send_count: number
          user_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "staff_invitations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      request_account_deletion: {
        Args: {
          reason?: string
        }
        Returns: string
      }
      request_subscription_cancellation: {
        Args: {
          reason?: string
          target_subscription_id: string
        }
        Returns: string
      }
      search_videos: {
        Args: {
          category_slug?: string
          q?: string
          result_limit?: number
          result_offset?: number
        }
        Returns: {
          category_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          duration_seconds: number | null
          id: string
          is_featured: boolean
          is_placeholder: boolean
          is_published: boolean
          published_at: string | null
          recorded_on: string | null
          search: unknown | null
          slug: string
          speaker: string | null
          summary: string | null
          thumbnail_url: string | null
          title: string
          updated_at: string
          youtube_url: string | null
          youtube_video_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "videos"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      send_ministry_update: {
        Args: {
          audiences: string[]
          body: string
          expected_recipients: number
          subject: string
          update_id: string
        }
        Returns: {
          audiences: string[]
          body: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          cursor_email: string
          id: string
          queued_count: number
          recipient_count: number
          status: string
          subject: string
        }
        SetofOptions: {
          from: "*"
          to: "ministry_updates"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      submission_guard: {
        Args: {
          _body: string
          _email: string
          _event_id?: string
          _form: string
          _places?: number
          _status?: string
        }
        Returns: undefined
      }
      subscribe_newsletter: {
        Args: {
          email: string
          full_name?: string
          source?: string
        }
        Returns: undefined
      }
      take_checkout_slot: {
        Args: {
          p_buckets: string[]
          p_limits: number[]
          p_window_seconds: number
        }
        Returns: boolean
      }
      unsubscribe_email_list: {
        Args: {
          list?: string
          token: string
        }
        Returns: boolean
      }
      unsubscribe_newsletter: {
        Args: {
          token: string
        }
        Returns: boolean
      }
      welcome_member: {
        Args: {
          member_id: string
        }
        Returns: undefined
      }
    }
    Enums: {
      activity_domain:
        | "content"
        | "members"
        | "media"
        | "events"
        | "prayer"
        | "testimonies"
        | "newsletter"
        | "contact"
        | "finance"
        | "roles"
      app_role:
        | "super_admin"
        | "ministry_admin"
        | "media_manager"
        | "events_manager"
        | "prayer_team"
        | "finance_manager"
      contact_status:
        | "new"
        | "in_progress"
        | "resolved"
        | "spam"
      content_audience: "public" | "members" | "partners"
      donation_frequency: "once" | "monthly" | "annual"
      donation_status:
        | "pending"
        | "paid"
        | "failed"
        | "cancelled"
        | "refunded"
      donor_display_preference: "public_name" | "anonymous"
      email_status:
        | "pending"
        | "sending"
        | "sent"
        | "failed"
        | "cancelled"
      event_status:
        | "draft"
        | "published"
        | "postponed"
        | "cancelled"
        | "completed"
      event_type:
        | "conference"
        | "revival"
        | "service"
        | "outreach"
        | "prayer_meeting"
        | "special_event"
      name_display_preference: "full_name" | "first_name_only" | "anonymous"
      newsletter_status: "pending" | "subscribed" | "unsubscribed"
      offer_status:
        | "new"
        | "contacted"
        | "accepted"
        | "declined"
        | "closed"
      partner_status: "active" | "paused" | "inactive"
      partnership_offer_type:
        | "volunteering"
        | "professional_services"
        | "equipment"
        | "sponsorship"
        | "other"
      payment_provider:
        | "payfast"
        | "yoco"
        | "peach_payments"
        | "paypal"
        | "eft"
        | "manual"
      prayer_category:
        | "salvation"
        | "healing"
        | "family"
        | "finances"
        | "employment"
        | "guidance"
        | "deliverance"
        | "thanksgiving"
        | "other"
      prayer_status:
        | "pending"
        | "praying"
        | "followed_up"
        | "closed"
      refund_status:
        | "requested"
        | "approved"
        | "rejected"
        | "processed"
      registration_status:
        | "registered"
        | "waitlisted"
        | "cancelled"
        | "attended"
      resource_type:
        | "document"
        | "video"
        | "audio"
        | "link"
      subscription_status:
        | "pending"
        | "active"
        | "paused"
        | "past_due"
        | "cancelled"
      testimony_status:
        | "pending"
        | "approved"
        | "rejected"
        | "archived"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      activity_domain: [
        "content",
        "members",
        "media",
        "events",
        "prayer",
        "testimonies",
        "newsletter",
        "contact",
        "finance",
        "roles",
      ],
      app_role: [
        "super_admin",
        "ministry_admin",
        "media_manager",
        "events_manager",
        "prayer_team",
        "finance_manager",
      ],
      contact_status: [
        "new",
        "in_progress",
        "resolved",
        "spam",
      ],
      content_audience: [
        "public",
        "members",
        "partners",
      ],
      donation_frequency: [
        "once",
        "monthly",
        "annual",
      ],
      donation_status: [
        "pending",
        "paid",
        "failed",
        "cancelled",
        "refunded",
      ],
      donor_display_preference: [
        "public_name",
        "anonymous",
      ],
      email_status: [
        "pending",
        "sending",
        "sent",
        "failed",
        "cancelled",
      ],
      event_status: [
        "draft",
        "published",
        "postponed",
        "cancelled",
        "completed",
      ],
      event_type: [
        "conference",
        "revival",
        "service",
        "outreach",
        "prayer_meeting",
        "special_event",
      ],
      name_display_preference: [
        "full_name",
        "first_name_only",
        "anonymous",
      ],
      newsletter_status: [
        "pending",
        "subscribed",
        "unsubscribed",
      ],
      offer_status: [
        "new",
        "contacted",
        "accepted",
        "declined",
        "closed",
      ],
      partner_status: [
        "active",
        "paused",
        "inactive",
      ],
      partnership_offer_type: [
        "volunteering",
        "professional_services",
        "equipment",
        "sponsorship",
        "other",
      ],
      payment_provider: [
        "payfast",
        "yoco",
        "peach_payments",
        "paypal",
        "eft",
        "manual",
      ],
      prayer_category: [
        "salvation",
        "healing",
        "family",
        "finances",
        "employment",
        "guidance",
        "deliverance",
        "thanksgiving",
        "other",
      ],
      prayer_status: [
        "pending",
        "praying",
        "followed_up",
        "closed",
      ],
      refund_status: [
        "requested",
        "approved",
        "rejected",
        "processed",
      ],
      registration_status: [
        "registered",
        "waitlisted",
        "cancelled",
        "attended",
      ],
      resource_type: [
        "document",
        "video",
        "audio",
        "link",
      ],
      subscription_status: [
        "pending",
        "active",
        "paused",
        "past_due",
        "cancelled",
      ],
      testimony_status: [
        "pending",
        "approved",
        "rejected",
        "archived",
      ],
    },
  },
} as const
