package com.example.inventory;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Tracks SKUs in a warehouse, applies pricing rules, and reports low stock.
 * Not thread-safe; wrap with a lock if you call from multiple threads.
 */
public class InventoryManager {

    public static final int DEFAULT_LOW_STOCK_THRESHOLD = 5;
    private static final String AUDIT_LOG_PREFIX = "[INV]";

    private final Map<String, Item> items = new HashMap<>();
    private final List<PriceRule> rules = new ArrayList<>();
    private int lowStockThreshold;
    private Instant lastAuditAt;

    static {
        System.out.println(AUDIT_LOG_PREFIX + " InventoryManager class loaded");
    }

    public InventoryManager() {
        this(DEFAULT_LOW_STOCK_THRESHOLD);
    }

    public InventoryManager(int lowStockThreshold) {
        this.lowStockThreshold = lowStockThreshold;
        this.lastAuditAt = Instant.now();
    }

    public void addItem(String sku, String name, int quantity, double basePrice) {
        if (sku == null || sku.isBlank()) {
            throw new IllegalArgumentException("sku required");
        }
        items.put(sku, new Item(sku, name, quantity, basePrice));
    }

    public Optional<Item> findItem(String sku) {
        return Optional.ofNullable(items.get(sku));
    }

    public int adjustStock(String sku, int delta) {
        Item item = items.get(sku);
        if (item == null) {
            throw new IllegalStateException("unknown sku: " + sku);
        }
        item.quantity += delta;
        if (item.quantity < 0) {
            item.quantity = 0;
        }
        return item.quantity;
    }

    public void registerRule(PriceRule rule) {
        rules.add(rule);
    }

    public double priceFor(String sku) {
        Item item = items.get(sku);
        if (item == null) return 0.0;
        double price = item.basePrice;
        for (PriceRule rule : rules) {
            price = rule.apply(item, price);
        }
        return Math.max(price, 0.0);
    }

    public List<Item> lowStock() {
        List<Item> out = new ArrayList<>();
        for (Item item : items.values()) {
            if (item.quantity <= lowStockThreshold) {
                out.add(item);
            }
        }
        return out;
    }

    public Report runAudit() {
        Report r = new Report(items.size(), lowStock().size(), Instant.now());
        lastAuditAt = r.timestamp;
        return r;
    }

    public Instant getLastAuditAt() {
        return lastAuditAt;
    }

    /** A single SKU's worth of stock. */
    public static class Item {
        public final String sku;
        public final String name;
        int quantity;
        double basePrice;

        public Item(String sku, String name, int quantity, double basePrice) {
            this.sku = sku;
            this.name = name;
            this.quantity = quantity;
            this.basePrice = basePrice;
        }

        public int getQuantity() {
            return quantity;
        }
    }

    /** Strategy that can rewrite the displayed price for an item. */
    public interface PriceRule {
        double apply(Item item, double currentPrice);
    }

    /** Applies a flat percentage discount to every item. */
    public static class PercentDiscount implements PriceRule {
        private final double percent;

        public PercentDiscount(double percent) {
            this.percent = percent;
        }

        @Override
        public double apply(Item item, double currentPrice) {
            return currentPrice * (1.0 - percent / 100.0);
        }
    }

    public enum Channel {
        WEB,
        STORE,
        WHOLESALE
    }

    public record Report(int totalItems, int lowStockCount, Instant timestamp) {}
}
