// Generated from the connected Supabase project after product_colors_locale; extended by hand
// with 20261212_product_french and 20261212_contact_messages (regenerate after applying them).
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
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      security_events: {
        Row: { id: number; at: string; kind: string; details: Json }
        Insert: { id?: never }
        Update: { id?: never }
        Relationships: []
      }
      admin_audit: {
        Row: { id: number; at: string; actor: string; action: string; target: string; details: Json }
        Insert: { id?: never }
        Update: { id?: never }
        Relationships: []
      }
      fulfilled_orders: {
        Row: { session_id: string; user_id: string | null; amount_total: number; currency: string; items: Json; oversold: boolean;
          refunded_cents: number; fulfilled_at: string; refunded_at: string | null }
        Insert: { id?: never }
        Update: { id?: never }
        Relationships: []
      }
      contact_messages: {
        Row: {
          attachment_paths: string[]
          created_at: string
          email: string
          handled: boolean
          id: string
          locale: string
          message: string
          name: string
          phone: string
          sender_hash: string
        }
        Insert: {
          attachment_paths?: string[]
          created_at?: string
          email: string
          handled?: boolean
          id?: string
          locale: string
          message: string
          name: string
          phone?: string
          sender_hash: string
        }
        Update: {
          attachment_paths?: string[]
          created_at?: string
          email?: string
          handled?: boolean
          id?: string
          locale?: string
          message?: string
          name?: string
          phone?: string
          sender_hash?: string
        }
        Relationships: []
      }
      cor: {
        Row: {
          hex: string | null
          extra_hexes: string[]
          id: string
          locale: string
          name: string
          product_id: string
          sort_order: number
        }
        Insert: {
          hex?: string | null
          extra_hexes?: string[]
          id?: string
          locale: string
          name: string
          product_id: string
          sort_order: number
        }
        Update: {
          hex?: string | null
          extra_hexes?: string[]
          id?: string
          locale?: string
          name?: string
          product_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "cor_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          amount_off_cad_cents: number | null
          code: string
          created_at: string
          created_by: string | null
          discount_type: string
          expires_at: string | null
          id: string
          is_active: boolean
          max_uses: number | null
          percent_off: number | null
          starts_at: string | null
          updated_at: string
          used_count: number
        }
        Insert: {
          amount_off_cad_cents?: number | null
          code: string
          created_at?: string
          created_by?: string | null
          discount_type: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number | null
          percent_off?: number | null
          starts_at?: string | null
          updated_at?: string
          used_count?: number
        }
        Update: {
          amount_off_cad_cents?: number | null
          code?: string
          created_at?: string
          created_by?: string | null
          discount_type?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          max_uses?: number | null
          percent_off?: number | null
          starts_at?: string | null
          updated_at?: string
          used_count?: number
        }
        Relationships: []
      }
      filaments: {
        Row: {
          created_at: string
          hex: string
          id: string
          is_active: boolean
          material: string
          name_en: string
          name_fr: string
          name_pt: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          hex: string
          id?: string
          is_active?: boolean
          material?: string
          name_en: string
          name_fr?: string
          name_pt: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          hex?: string
          id?: string
          is_active?: boolean
          material?: string
          name_en?: string
          name_fr?: string
          name_pt?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      products: {
        Row: {
          care_en: string
          care_es: string
          care_fr: string
          care_pt: string
          category_en: string
          category_es: string
          category_fr: string
          category_pt: string
          created_at: string
          created_by: string | null
          depth_cm: number | null
          description_en: string
          description_es: string
          description_fr: string
          description_pt: string
          extra_image_paths: string[]
          customer_photo: boolean
          custom_colors: boolean
          photo_colors: Json
          finish_en: string
          finish_es: string
          finish_fr: string
          finish_pt: string
          height_cm: number | null
          id: string
          image_path: string
          is_active: boolean
          material_en: string
          material_es: string
          material_fr: string
          material_pt: string
          model_bytes: number | null
          model_path: string | null
          name_en: string
          name_es: string
          name_fr: string
          name_pt: string
          price_cad_cents: number | null
          sort_order: number
          stock_quantity: number | null
          updated_at: string
          view_count: number
          weight_g: number | null
          width_cm: number | null
        }
        Insert: {
          care_en?: string
          care_es?: string
          care_fr?: string
          care_pt?: string
          category_en?: string
          category_es?: string
          category_fr?: string
          category_pt?: string
          created_at?: string
          created_by?: string | null
          depth_cm?: number | null
          description_en: string
          description_es: string
          description_fr: string
          description_pt: string
          extra_image_paths?: string[]
          customer_photo?: boolean
          custom_colors?: boolean
          photo_colors?: Json
          finish_en?: string
          finish_es?: string
          finish_fr?: string
          finish_pt?: string
          height_cm?: number | null
          id?: string
          image_path: string
          is_active?: boolean
          material_en?: string
          material_es?: string
          material_fr?: string
          material_pt?: string
          model_bytes?: number | null
          model_path?: string | null
          name_en: string
          name_es: string
          name_fr: string
          name_pt: string
          price_cad_cents?: number | null
          sort_order?: number
          stock_quantity?: number | null
          updated_at?: string
          view_count?: number
          weight_g?: number | null
          width_cm?: number | null
        }
        Update: {
          care_en?: string
          care_es?: string
          care_fr?: string
          care_pt?: string
          category_en?: string
          category_es?: string
          category_fr?: string
          category_pt?: string
          created_at?: string
          created_by?: string | null
          depth_cm?: number | null
          description_en?: string
          description_es?: string
          description_fr?: string
          description_pt?: string
          extra_image_paths?: string[]
          customer_photo?: boolean
          custom_colors?: boolean
          photo_colors?: Json
          finish_en?: string
          finish_es?: string
          finish_fr?: string
          finish_pt?: string
          height_cm?: number | null
          id?: string
          image_path?: string
          is_active?: boolean
          material_en?: string
          material_es?: string
          material_fr?: string
          material_pt?: string
          model_bytes?: number | null
          model_path?: string | null
          name_en?: string
          name_es?: string
          name_fr?: string
          name_pt?: string
          price_cad_cents?: number | null
          sort_order?: number
          stock_quantity?: number | null
          updated_at?: string
          view_count?: number
          weight_g?: number | null
          width_cm?: number | null
        }
        Relationships: []
      }
      saved_addresses: {
        Row: {
          city: string
          created_at: string
          id: string
          line1: string
          line2: string
          name: string
          postal_code: string
          province: string
          updated_at: string
          user_id: string
        }
        Insert: {
          city: string
          line1: string
          line2?: string
          name: string
          postal_code: string
          province: string
        }
        Update: {
          city?: string
          line1?: string
          line2?: string
          name?: string
          postal_code?: string
          province?: string
        }
        Relationships: []
      }
      site_settings: {
        Row: {
          id: boolean
          maintenance_mode: boolean
          admin_mfa_required: boolean
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          id?: boolean
          maintenance_mode?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          maintenance_mode?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      users: {
        Row: {
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          is_admin: boolean
          updated_at: string
        }
        Insert: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          is_admin?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          is_admin?: boolean
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      is_admin: { Args: never; Returns: boolean }
      products_valid_extra_paths: {
        Args: { paths: string[] }
        Returns: boolean
      }
      save_product_with_colors: {
        Args: { p_colors: Json; p_id: string; p_product: Json }
        Returns: string
      }
      submit_contact_message: {
        Args: { p_email: string; p_locale: string; p_message: string; p_name: string; p_phone: string; p_sender_hash: string; p_token?: string; p_ticket?: string; p_attachments?: string[] }
        Returns: string
      }
      create_contact_upload_ticket: { Args: { p_sender_hash: string; p_token?: string }; Returns: string }
      quote_coupon: { Args: { p_code: string; p_subtotal: number; p_token?: string }; Returns: Json }
      reserve_coupon: { Args: { p_code: string; p_request: string; p_subtotal: number; p_expires_at: string; p_token?: string }; Returns: Json }
      attach_coupon_stripe: { Args: { p_redemption: string; p_stripe_coupon: string; p_token?: string }; Returns: boolean }
      attach_coupon_session: { Args: { p_redemption: string; p_session: string; p_token?: string }; Returns: boolean }
      release_coupon_request: { Args: { p_redemption: string; p_token?: string }; Returns: undefined }
      release_coupon_session: { Args: { p_session: string; p_token?: string }; Returns: undefined }
      confirm_coupon: { Args: { p_session: string; p_discount: number; p_stripe_coupon: string | null; p_token?: string }; Returns: string }
      take_action_slot: { Args: { p_action: string }; Returns: boolean }
      create_order_photo_ticket: { Args: { p_token?: string }; Returns: string }
      finish_order_photo_ticket: { Args: { p_ticket: string; p_token?: string }; Returns: boolean }
      order_photos_owned: { Args: { p_paths: string[] }; Returns: number }
      note_security_event: { Args: { p_kind: string; p_details?: Json; p_token?: string }; Returns: undefined }
      log_admin_action: { Args: { p_action: string; p_target?: string; p_details?: Json }; Returns: undefined }
      reserve_stock: { Args: { p_session: string; p_items: Json; p_expires_at: string; p_token?: string }; Returns: boolean }
      extend_reservation: { Args: { p_session: string; p_expires_at: string; p_token?: string }; Returns: undefined }
      release_reservation: { Args: { p_session: string; p_token?: string }; Returns: undefined }
      fulfill_checkout: { Args: { p_session: string; p_user: string | null; p_amount: number; p_currency: string; p_items: Json; p_token?: string }; Returns: string }
      record_refund: { Args: { p_session: string; p_refunded_cents: number; p_token?: string }; Returns: string }
      take_order_lock: { Args: { p_order: string }; Returns: string | null }
      set_admin_mfa_required: { Args: { p_on: boolean }; Returns: boolean }
      release_order_lock: { Args: { p_order: string; p_holder: string }; Returns: undefined }
      login_allowed: { Args: { p_pair: string; p_ip: string; p_token?: string }; Returns: boolean }
      note_login_failure: { Args: { p_pair: string; p_ip: string; p_token?: string }; Returns: undefined }
      clear_login_failures: { Args: { p_pair: string; p_token?: string }; Returns: undefined }
      track_product_view: { Args: { product_id: string }; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
